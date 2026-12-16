// Hauptbereich: Begrüßung mit Modus-Kacheln oder Chatverlauf.

import { h, icon, copyText, BlobUrls, downloadBlob } from './dom.js';
import { renderInto } from '../markdown.js';
import { noteFor } from '../chat-service.js';
import { getBlob } from '../store.js';
import { TEXTS } from '../texts.js';

export function createChatView({ onEditImage = () => {} } = {}) {
  const root = document.getElementById('chat');
  const blobUrls = new BlobUrls();
  let list = null;
  const pending = new Map(); // message.id -> neueste Version (für rAF-Drosselung)
  let frame = 0;

  function nearBottom() {
    return root.scrollHeight - root.scrollTop - root.clientHeight < 120;
  }
  function scrollToBottom() {
    root.scrollTop = root.scrollHeight;
  }

  /** Begrüßung. configured=false zeigt den Eltern-Hinweis statt der Kacheln. */
  function showWelcome({ name, modes, configured, onPick }) {
    blobUrls.clear();
    list = null;
    const content = configured
      ? [
          h('p', { class: 'welcome-sub' }, 'Was möchtest du heute machen?'),
          h(
            'div',
            { class: 'mode-grid' },
            modes.map((m) =>
              h(
                'button',
                { type: 'button', class: 'mode-card', dataset: { mode: m.id }, onclick: () => onPick(m.id) },
                h('img', { src: m.icon, alt: '', class: 'mode-card-icon', width: 64, height: 64 }),
                h('span', { class: 'mode-card-title' }, m.title),
                h('span', { class: 'mode-card-desc' }, m.description),
              ),
            ),
          ),
        ]
      : [h('p', { class: 'notice' }, TEXTS.errors.notConfigured)];

    root.replaceChildren(
      h('section', { class: 'welcome' }, h('h1', { class: 'welcome-title' }, name ? `Hallo ${name}!` : 'Hallo!'), ...content),
    );
    root.scrollTop = 0;
  }

  let introNote = null;

  /** Chatverlauf anzeigen. mode wird für die Einleitung genutzt. */
  function showChat({ mode, messages, note = '' }) {
    blobUrls.clear();
    pending.clear();
    list = h('ol', { class: 'messages', role: 'log', 'aria-label': 'Chatverlauf' });
    const extra = mode.capabilities.imageOut
      ? [h('p', { class: 'chat-intro-hint' }, TEXTS.paint.costHint), h('p', { class: 'chat-intro-hint' }, TEXTS.paint.formatHint), (introNote = h('p', { class: 'chat-intro-hint chat-intro-left' }, note))]
      : ((introNote = null), []);
    const intro = h('div', { class: 'chat-intro', dataset: { mode: mode.id } },
      h('img', { src: mode.icon, alt: '', width: 40, height: 40 }),
      h('div', { class: 'chat-intro-text' }, h('p', {}, mode.description), ...extra),
    );
    root.replaceChildren(intro, list);
    for (const m of messages) list.appendChild(renderMessage(m));
    scrollToBottom();
  }

  function renderMessage(msg) {
    const li = h('li', { class: `msg msg-${msg.role}`, dataset: { id: msg.id } });
    fillMessage(li, msg);
    return li;
  }

  function fillMessage(li, msg) {
    const text = msg.parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
    const bubble = h('div', { class: 'bubble' });
    li.classList.toggle('is-streaming', msg.status === 'streaming');
    li.classList.toggle('is-error', msg.status === 'error');

    if (msg.role === 'user') {
      if (text) bubble.appendChild(h('p', { class: 'user-text' }, text));
      appendImages(bubble, msg);
    } else {
      if (text) {
        const md = h('div', { class: 'md' });
        renderInto(md, text);
        bubble.appendChild(md);
      }
      appendImages(bubble, msg); // auch gemalte Bilder (image_out)
      if (msg.status === 'streaming' && msg.meta && msg.meta.painting) {
        bubble.appendChild(
          h('div', { class: 'painting' },
            h('div', { class: 'typing', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
            h('span', {}, TEXTS.paint.painting),
          ),
        );
      } else if (msg.status === 'streaming' && !text) {
        bubble.appendChild(h('div', { class: 'typing', 'aria-label': 'Die KI schreibt…' }, h('span'), h('span'), h('span')));
      }
      const note = noteFor(msg);
      if (note) bubble.appendChild(h('p', { class: 'msg-note' }, note));
      if (text && msg.status !== 'streaming') bubble.appendChild(copyButton(text));
      const outs = msg.parts.filter((p) => p.type === 'image_out');
      if (outs.length) {
        bubble.appendChild(
          h('div', { class: 'msg-actions' }, ...outs.flatMap((p) => [saveButton(p.blobId, msg.createdAt), editButton(p.blobId)])),
        );
      }
    }
    li.setAttribute('aria-busy', msg.status === 'streaming' ? 'true' : 'false');
    li.replaceChildren(bubble);
  }

  function appendImages(bubble, msg) {
    const imgs = msg.parts.filter((p) => p.type === 'image_in' || p.type === 'image_out' || p.type === 'image_ref');
    if (!imgs.length) return;
    const wrap = h('div', { class: 'msg-images' });
    for (const p of imgs) {
      const out = p.type === 'image_out';
      const ref = p.type === 'image_ref';
      const img = h('img', {
        class: 'msg-image' + (out ? ' msg-image-out' : '') + (ref ? ' msg-image-ref' : ''),
        alt: out ? 'Gemaltes Bild' : ref ? 'Bild, das geändert werden soll' : 'Angehängtes Foto',
      });
      wrap.appendChild(ref ? h('figure', { class: 'msg-ref' }, h('figcaption', {}, '✏️ ' + TEXTS.paint.editing), img) : img);
      blobUrls.get(p.blobId, getBlob).then((url) => {
        if (url) img.src = url;
        else img.alt = 'Bild nicht mehr vorhanden';
      });
    }
    bubble.appendChild(wrap);
  }

  function saveButton(blobId, createdAt) {
    const btn = h('button', { type: 'button', class: 'copy-btn save-btn' }, icon('download', 18), h('span', {}, TEXTS.paint.save));
    btn.addEventListener('click', async () => {
      const blob = await getBlob(blobId);
      if (!blob) return;
      const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      const d = new Date(createdAt || Date.now());
      const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      downloadBlob(blob, `bild-${stamp}.${ext}`);
    });
    return btn;
  }

  function editButton(blobId) {
    const btn = h('button', { type: 'button', class: 'copy-btn edit-btn' }, icon('edit', 18), h('span', {}, TEXTS.paint.edit));
    btn.addEventListener('click', async () => onEditImage(blobId, await blobUrls.get(blobId, getBlob)));
    return btn;
  }

  /** Aktualisiert den Hinweis „Heute noch n Bilder“ in der Einleitung. */
  function setIntroNote(text) {
    if (introNote) introNote.textContent = text;
  }

  function copyButton(text) {
    const btn = h('button', { type: 'button', class: 'copy-btn', 'aria-label': 'Antwort kopieren' }, icon('copy', 18), h('span', {}, 'Kopieren'));
    btn.addEventListener('click', async () => {
      const ok = await copyText(text);
      btn.replaceChildren(icon(ok ? 'check' : 'close', 18), h('span', {}, ok ? 'Kopiert' : 'Ging nicht'));
      setTimeout(() => btn.replaceChildren(icon('copy', 18), h('span', {}, 'Kopieren')), 1800);
    });
    return btn;
  }

  function addMessage(msg) {
    if (!list) return;
    const stick = nearBottom();
    list.appendChild(renderMessage(msg));
    if (stick || msg.role === 'user') scrollToBottom();
  }

  /** Aktualisiert eine Nachricht; mehrere Updates pro Frame werden zusammengefasst. */
  function updateMessage(msg, { immediate = false } = {}) {
    if (!list) return;
    pending.set(msg.id, msg);
    if (immediate) return flush();
    if (!frame) frame = requestAnimationFrame(flush);
  }

  function flush() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!list) return pending.clear();
    const stick = nearBottom();
    for (const [id, msg] of pending) {
      const li = list.querySelector(`li[data-id="${CSS.escape(id)}"]`);
      if (li) fillMessage(li, msg);
    }
    pending.clear();
    if (stick) scrollToBottom();
  }

  return { showWelcome, showChat, addMessage, updateMessage, setIntroNote };
}

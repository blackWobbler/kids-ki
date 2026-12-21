// Eingabebereich: Text, Fotos (Klick, Drag-and-Drop, Einfügen), Senden/Stopp.

import { h, icon, setIcon } from './dom.js';
import { validateFile, compressImage, filesFromDataTransfer, ACCEPT_ATTR } from '../images.js';
import { texts } from '../texts.js';
import { THINKING, LANGUAGE_LEVELS, DEFAULT_LANGUAGE_LEVEL } from '../config.js';
import { getPref, setPref } from '../settings.js';

const MAX_IMAGES = 3;
const MAX_HEIGHT = 240;

const LEVEL_LABELS = { A1: 'A1 · Einstieg', A2: 'A2 · Grundlagen', B1: 'B1 · Mittelstufe', B2: 'B2 · Fortgeschritten' };

export function createComposer({ onSend, onStop, onOptionsChange = () => {} }) {
  const form = document.getElementById('composer');
  const input = document.getElementById('composer-input');
  const sendBtn = document.getElementById('send-btn');
  const photoBtn = document.getElementById('photo-btn');
  const fileInput = document.getElementById('file-input');
  const previews = document.getElementById('previews');
  const msgEl = document.getElementById('composer-msg');
  const main = document.getElementById('main');
  const overlay = document.getElementById('drop-overlay');
  const controls = document.getElementById('composer-controls');

  fileInput.accept = ACCEPT_ATTR;
  setIcon(photoBtn, 'photo');

  let images = []; // { blob, url }
  let editTarget = null; // Malen: { blobId, url } des Bildes, das geändert werden soll
  let basePlaceholder = '';
  let busy = false;
  let allowImages = false;
  let processing = 0; // Fotos in Verarbeitung
  // Assistant / language options of the current mode
  let currentMode = null;
  let thinking = 'normal';
  let model = '';
  let asImage = false;
  let language = null; // { level, translate } or null
  let enabledState = true;
  let ctxSettings = null;

  function say(text) {
    msgEl.textContent = text || '';
  }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, MAX_HEIGHT) + 'px';
  }

  function updateSend() {
    if (busy) {
      setIcon(sendBtn, 'stop');
      sendBtn.setAttribute('aria-label', 'Antwort stoppen');
      sendBtn.classList.add('is-stop');
      sendBtn.disabled = false;
    } else {
      setIcon(sendBtn, 'send');
      sendBtn.setAttribute('aria-label', 'Senden');
      sendBtn.classList.remove('is-stop');
      sendBtn.disabled = processing > 0 || (!input.value.trim() && !images.length);
    }
  }

  function renderPreviews() {
    const editChip = editTarget
      ? [
          h(
            'li',
            { class: 'preview preview-edit' },
            h('span', { class: 'preview-label' }, '✏️ ' + texts().paint.editing),
            h('img', { src: editTarget.url || '', alt: 'Bild, das geändert werden soll' }),
            h(
              'button',
              { type: 'button', class: 'preview-remove', 'aria-label': texts().paint.editRemove, title: texts().paint.editRemove, onclick: () => setEditTarget(null) },
              icon('close', 16),
            ),
          ),
        ]
      : [];
    previews.replaceChildren(
      ...editChip,
      ...images.map((img, i) =>
        h(
          'li',
          { class: 'preview' },
          h('img', { src: img.url, alt: `Foto ${i + 1}` }),
          h(
            'button',
            { type: 'button', class: 'preview-remove', 'aria-label': `Foto ${i + 1} entfernen`, onclick: () => removeImage(i) },
            icon('close', 16),
          ),
        ),
      ),
    );
    previews.hidden = images.length === 0 && !editTarget;
    input.placeholder = editTarget ? texts().paint.placeholderEdit : asImage ? 'Beschreib das Bild, das ich erstellen soll…' : basePlaceholder;
    updateSend();
  }

  function setEditTarget(target) {
    editTarget = target;
    renderPreviews();
    input.focus();
  }

  function removeImage(i) {
    URL.revokeObjectURL(images[i].url);
    images.splice(i, 1);
    renderPreviews();
    input.focus();
  }

  async function addFiles(files) {
    if (!allowImages || !files.length) return;
    say('');
    for (const f of files) {
      if (images.length + processing >= MAX_IMAGES) {
        say(`Höchstens ${MAX_IMAGES} Fotos pro Nachricht.`);
        break;
      }
      const problem = validateFile(f);
      if (problem) {
        say(texts().images[problem]);
        continue;
      }
      processing++;
      updateSend();
      try {
        const { blob } = await compressImage(f);
        images.push({ blob, url: URL.createObjectURL(blob) });
      } catch {
        say(texts().images.unreadable);
      } finally {
        processing--;
      }
    }
    renderPreviews();
  }

  function clear() {
    images.forEach((i) => URL.revokeObjectURL(i.url));
    images = [];
    editTarget = null;
    input.value = '';
    autosize();
    renderPreviews();
  }

  // --- Ereignisse ---

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return onStop();
    const text = input.value.trim();
    if ((!text && !images.length) || processing) return;
    if (editTarget && !text) return say('Schreib dazu, was ich ändern soll.');
    const blobs = images.map((i) => i.blob);
    const editBlobId = editTarget ? editTarget.blobId : null;
    const opts = {};
    if (currentMode && currentMode.thinking) {
      opts.thinking = thinking;
      opts.model = model;
    }
    if (asImage || (editBlobId && currentMode && currentMode.imageButton)) opts.asImage = true;
    if (language) opts.language = { ...language };
    say('');
    clear();
    if (asImage) {
      asImage = false;
      renderControls();
    }
    onSend(text, blobs, editBlobId, opts);
  });

  // --- Options (assistant chat, language tiles) ---

  function segmented(label, options, value, onPick) {
    return h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': label },
      ...options.map(([id, text, title]) =>
        h('button', { type: 'button', class: 'segmented-btn', 'aria-pressed': String(id === value), title: title || false, dataset: { value: id }, onclick: () => onPick(id) }, text),
      ),
    );
  }

  function renderControls() {
    const items = [];
    const mode = currentMode;
    const s = ctxSettings;
    if (mode && mode.thinking) {
      items.push(
        segmented(
          'Denktiefe',
          [
            ['normal', THINKING.normal.label, 'Schnell und günstig, für die meisten Fragen'],
            ['deep', THINKING.deep.label, 'Denkt länger nach, für anspruchsvolle Aufgaben (teurer)'],
            ['expert', THINKING.expert.label, 'Stärkstes Modell, für sehr schwierige Aufgaben (am teuersten)'],
          ],
          thinking,
          (id) => {
            thinking = id;
            renderControls();
            onOptionsChange({ thinking, model });
          },
        ),
      );
      const models = s && s.profile.ageGroup === 'adult' ? s.adultModels : [];
      if (models.length) {
        const sel = h(
          'select',
          { class: 'control-select', id: 'model-select', 'aria-label': 'Modell', title: 'Modell für „Normal“' },
          h('option', { value: '' }, 'Standard (' + s.models.chat + ')'),
          ...models.map((m) => h('option', { value: m }, m)),
        );
        // A model that was removed from the list stays selectable for old chats.
        if (model && !models.includes(model)) sel.appendChild(h('option', { value: model }, model));
        sel.value = model;
        sel.disabled = thinking !== 'normal' || !enabledState;
        sel.addEventListener('change', () => {
          model = sel.value;
          onOptionsChange({ thinking, model });
        });
        items.push(sel);
      }
    }
    if (mode && mode.imageButton && s && s.limits.imagesPerDay > 0) {
      items.push(
        h(
          'button',
          {
            type: 'button',
            class: 'toggle-btn',
            id: 'image-toggle',
            'aria-pressed': String(asImage),
            title: texts().paint.costHint,
            onclick: () => {
              asImage = !asImage;
              renderControls();
              renderPreviews();
              input.focus();
            },
          },
          icon('image', 18),
          h('span', {}, 'Bild erstellen'),
        ),
      );
    }
    if (language) {
      const sel = h(
        'select',
        { class: 'control-select', id: 'level-select', 'aria-label': 'Sprachniveau' },
        ...LANGUAGE_LEVELS.map((l) => h('option', { value: l }, LEVEL_LABELS[l] || l)),
      );
      sel.value = language.level;
      sel.addEventListener('change', () => {
        language = { ...language, level: sel.value };
        setPref('lang.' + mode.language, language);
      });
      items.push(sel);
      items.push(
        h(
          'button',
          {
            type: 'button',
            class: 'toggle-btn',
            id: 'translate-toggle',
            'aria-pressed': String(language.translate),
            title: 'Deutsche Übersetzung unter jeder Antwort',
            onclick: () => {
              language = { ...language, translate: !language.translate };
              setPref('lang.' + mode.language, language);
              renderControls();
            },
          },
          h('span', {}, 'Deutsch'),
        ),
      );
    }
    controls.replaceChildren(...items);
    controls.hidden = items.length === 0;
    for (const el of controls.querySelectorAll('button, select')) {
      if (!enabledState) el.disabled = true;
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!busy) form.requestSubmit();
    }
  });
  input.addEventListener('input', () => {
    autosize();
    updateSend();
  });
  input.addEventListener('paste', (e) => {
    const files = filesFromDataTransfer(e.clipboardData);
    if (files.length && allowImages) {
      e.preventDefault();
      addFiles(files);
    }
  });

  photoBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    addFiles(Array.from(fileInput.files || []));
    fileInput.value = '';
  });

  // Drag-and-Drop auf den ganzen Hauptbereich
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  main.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || form.hidden) return;
    e.preventDefault();
    dragDepth++;
    overlay.hidden = false;
    overlay.querySelector('p').textContent = allowImages ? 'Foto hier loslassen' : 'In diesem Modus gehen keine Fotos.';
  });
  main.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || form.hidden) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = allowImages ? 'copy' : 'none';
  });
  main.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay.hidden = true;
  });
  main.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    overlay.hidden = true;
    addFiles(filesFromDataTransfer(e.dataTransfer));
  });
  // Bilder, die neben das Ziel fallen, sollen den Browser nicht wegnavigieren.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  renderPreviews();

  return {
    show(visible) {
      form.hidden = !visible;
    },
    /**
     * @param {object} mode
     * @param {object} [ctx] { chat, settings }: options are reset from the chat
     *   (a new chat starts with "Normal" and the default model).
     */
    setMode(mode, ctx = {}) {
      currentMode = mode || null;
      ctxSettings = ctx.settings || null;
      thinking = (ctx.chat && THINKING[ctx.chat.thinking] && ctx.chat.thinking) || 'normal';
      model = (ctx.chat && ctx.chat.model) || '';
      asImage = false;
      language = null;
      if (mode && mode.language && ctxSettings && ctxSettings.profile.ageGroup !== 'kind') {
        const saved = getPref('lang.' + mode.language) || {};
        language = {
          level: LANGUAGE_LEVELS.includes(saved.level) ? saved.level : DEFAULT_LANGUAGE_LEVEL,
          translate: saved.translate === true,
        };
      }
      allowImages = Boolean(mode && mode.capabilities.imageIn);
      photoBtn.hidden = !allowImages;
      basePlaceholder = (mode && mode.placeholder) || 'Schreib hier deine Frage…';
      editTarget = null;
      renderControls();
      if (!allowImages && images.length) clear();
      else renderPreviews();
    },
    setBusy(b) {
      busy = b;
      updateSend();
    },
    setEnabled(enabled) {
      enabledState = Boolean(enabled);
      renderControls();
      input.disabled = !enabled;
      photoBtn.disabled = !enabled;
      if (!enabled) sendBtn.disabled = true;
      else updateSend();
    },
    focus() {
      input.focus();
    },
    say,
    clear,
    setEditTarget,
  };
}

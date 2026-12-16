// Eingabebereich: Text, Fotos (Klick, Drag-and-Drop, Einfügen), Senden/Stopp.

import { h, icon, setIcon } from './dom.js';
import { validateFile, compressImage, filesFromDataTransfer, ACCEPT_ATTR } from '../images.js';
import { TEXTS } from '../texts.js';

const MAX_IMAGES = 3;
const MAX_HEIGHT = 240;

export function createComposer({ onSend, onStop }) {
  const form = document.getElementById('composer');
  const input = document.getElementById('composer-input');
  const sendBtn = document.getElementById('send-btn');
  const photoBtn = document.getElementById('photo-btn');
  const fileInput = document.getElementById('file-input');
  const previews = document.getElementById('previews');
  const msgEl = document.getElementById('composer-msg');
  const main = document.getElementById('main');
  const overlay = document.getElementById('drop-overlay');

  fileInput.accept = ACCEPT_ATTR;
  setIcon(photoBtn, 'photo');

  let images = []; // { blob, url }
  let editTarget = null; // Malen: { blobId, url } des Bildes, das geändert werden soll
  let basePlaceholder = '';
  let busy = false;
  let allowImages = false;
  let processing = 0; // Fotos in Verarbeitung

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
            h('span', { class: 'preview-label' }, '✏️ ' + TEXTS.paint.editing),
            h('img', { src: editTarget.url || '', alt: 'Bild, das geändert werden soll' }),
            h(
              'button',
              { type: 'button', class: 'preview-remove', 'aria-label': TEXTS.paint.editRemove, title: TEXTS.paint.editRemove, onclick: () => setEditTarget(null) },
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
    input.placeholder = editTarget ? TEXTS.paint.placeholderEdit : basePlaceholder;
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
        say(TEXTS.images[problem]);
        continue;
      }
      processing++;
      updateSend();
      try {
        const { blob } = await compressImage(f);
        images.push({ blob, url: URL.createObjectURL(blob) });
      } catch {
        say(TEXTS.images.unreadable);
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
    say('');
    clear();
    onSend(text, blobs, editBlobId);
  });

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
    setMode(mode) {
      allowImages = Boolean(mode && mode.capabilities.imageIn);
      photoBtn.hidden = !allowImages;
      basePlaceholder = (mode && mode.placeholder) || 'Schreib hier deine Frage…';
      editTarget = null;
      if (!allowImages && images.length) clear();
      else renderPreviews();
    },
    setBusy(b) {
      busy = b;
      updateSend();
    },
    setEnabled(enabled) {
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

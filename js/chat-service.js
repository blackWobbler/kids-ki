// Ablaufsteuerung für eine Nachricht: speichern, Kontext bauen, streamen,
// Ergebnis sichern. Die UI ruft nur diese Funktionen auf und rendert.

import * as store from './store.js';
import { getSettings, getPrompt, setLastError } from './settings.js';
import { getMode } from './modes.js';
import { buildRequestMessages } from './context.js';
import { streamChat, ApiError } from './api.js';
import { blobToDataUrl } from './images.js';
import { TEXTS } from './texts.js';

const PERSIST_EVERY_MS = 1000;

export async function startChat(modeId) {
  if (!getMode(modeId)) throw new Error('Unbekannter Modus: ' + modeId);
  return store.createChat({ modeId });
}

/** Kindgerechter Text für eine gespeicherte Fehler-Nachricht. */
export function errorTextFor(kind) {
  return new ApiError(kind).userMessage;
}

/**
 * Sendet eine Nachricht und streamt die Antwort.
 *
 * @param {object} o
 * @param {object} o.chat           Chat-Objekt aus dem Store
 * @param {string} o.text           Eingabe des Kindes
 * @param {Blob[]} [o.images]       bereits komprimierte Fotos (images.compressImage)
 * @param {(ev: {type, message}) => void} [o.onUpdate]
 *        type: 'user' (Kind-Nachricht gespeichert), 'start' (Antwort beginnt),
 *              'delta' (neuer Text), 'end' (fertig, abgebrochen oder Fehler)
 * @returns {{ abort: () => void, done: Promise<object> }}  done liefert die finale KI-Nachricht
 */
export function sendMessage({ chat, text, images = [], onUpdate = () => {} }) {
  const controller = new AbortController();
  const done = run({ chat, text, images, onUpdate, signal: controller.signal });
  return { abort: () => controller.abort(), done };
}

async function run({ chat, text, images, onUpdate, signal }) {
  const settings = getSettings();
  const mode = getMode(chat.modeId);
  if (!mode || !mode.enabled) throw new Error('Modus nicht verfügbar');
  if (mode.transport !== 'chat') throw new Error('Transport noch nicht implementiert: ' + mode.transport);

  // 1. Nachricht des Kindes speichern
  const parts = [];
  const clean = String(text || '').trim();
  if (clean) parts.push({ type: 'text', text: clean });
  if (mode.capabilities.imageIn) {
    for (const blob of images) parts.push({ type: 'image_in', blobId: await store.putBlob(blob) });
  }
  if (!parts.length) throw new Error('Leere Nachricht');

  const history = await store.getMessages(chat.id);
  const userMsg = await store.addMessage(chat.id, { role: 'user', parts });
  if (!history.length && !chat.titleCustom) {
    await store.updateChat(chat.id, { title: store.titleFromText(clean || 'Foto-Frage') });
  }
  onUpdate({ type: 'user', message: userMsg });

  // 2. Platzhalter für die Antwort
  let reply = await store.addMessage(chat.id, {
    role: 'assistant',
    parts: [{ type: 'text', text: '' }],
    status: 'streaming',
  });
  onUpdate({ type: 'start', message: reply });

  const finish = async (patch) => {
    reply = (await store.updateMessage(reply.id, patch)) || { ...reply, ...patch };
    onUpdate({ type: 'end', message: reply });
    return reply;
  };

  if (!settings.apiKey) {
    return finish({ status: 'error', meta: { errorKind: 'config' } });
  }

  // 3. Kontext bauen
  const { messages, hasImage } = await buildRequestMessages({
    messages: [...history, userMsg],
    mode,
    profile: settings.profile,
    limits: settings.limits,
    getPrompt,
    resolveImage: async (id) => {
      const b = await store.getBlob(id);
      return b ? blobToDataUrl(b) : null;
    },
  });
  const model = hasImage ? settings.models.vision : settings.models[mode.modelKey];

  // 4. Streamen, regelmäßig zwischenspeichern
  let lastPersist = Date.now();
  const live = (t) => ({ ...reply, parts: [{ type: 'text', text: t }] });

  try {
    const res = await streamChat({
      apiKey: settings.apiKey,
      model,
      messages,
      maxTokens: settings.limits.maxTokens,
      signal,
      onDelta: (_d, full) => {
        onUpdate({ type: 'delta', message: live(full) });
        if (Date.now() - lastPersist > PERSIST_EVERY_MS) {
          lastPersist = Date.now();
          store.updateMessage(reply.id, { parts: [{ type: 'text', text: full }] }).catch(() => {});
        }
      },
    });

    const meta = { model: res.model || model };
    if (res.finishReason === 'length') meta.truncated = true;
    if (!res.aborted && !res.text.trim()) {
      // z. B. Denkschritte haben max_tokens aufgebraucht
      return finish({ status: 'error', parts: [{ type: 'text', text: '' }], meta: { ...meta, errorKind: 'unknown' } });
    }
    return finish({
      status: res.aborted ? 'aborted' : 'done',
      parts: [{ type: 'text', text: res.text }],
      meta,
    });
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError('unknown', { detail: String(e && e.message) });
    setLastError({ kind: err.kind, status: err.status, detail: err.detail, model });
    return finish({
      status: 'error',
      parts: [{ type: 'text', text: err.partialText || '' }],
      meta: { errorKind: err.kind },
    });
  }
}

/** Hinweistext, der unter einer KI-Nachricht angezeigt werden soll (oder ''). */
export function noteFor(message) {
  if (message.status === 'error') return errorTextFor((message.meta && message.meta.errorKind) || 'unknown');
  if (message.status === 'aborted') return TEXTS.status.aborted;
  if (message.meta && message.meta.truncated) return TEXTS.status.truncated;
  return '';
}

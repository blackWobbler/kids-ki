// Ablaufsteuerung für eine Nachricht: speichern, Kontext bauen, streamen,
// Ergebnis sichern. Die UI ruft nur diese Funktionen auf und rendert.

import * as store from './store.js';
import { getSettings, getPrompt, setLastError, imagesLeftToday, countImage, effectiveModel, setLastRequest, getPref } from './settings.js';
import { getMode } from './modes.js';
import { buildRequestMessages, fillPlaceholders } from './context.js';
import { streamChat, generateImage, ApiError } from './api.js';
import { blobToDataUrl } from './images.js';
import { texts } from './texts.js';
import { THINKING, LANGUAGE_LEVELS, DEFAULT_LANGUAGE_LEVEL } from './config.js';

const PERSIST_EVERY_MS = 1000;

/**
 * @param {string} modeId
 * @param {object} [extra] { thinking, model } for the assistant chat
 */
export async function startChat(modeId, extra = {}) {
  if (!getMode(modeId)) throw new Error('Unbekannter Modus: ' + modeId);
  const { thinking, model } = extra || {};
  return store.createChat({ modeId, thinking: thinking && thinking !== 'normal' ? thinking : undefined, model: model || undefined });
}

/** Language settings (level, German translation) of a language tile; null if not applicable. */
export function languageFor(mode, profile, override) {
  // Kids keep the age-based level from the mode prompt.
  if (!mode || !mode.language || profile.ageGroup === 'kind') return null;
  const saved = override || getPref('lang.' + mode.language) || {};
  return {
    level: LANGUAGE_LEVELS.includes(saved.level) ? saved.level : DEFAULT_LANGUAGE_LEVEL,
    translate: saved.translate === true,
  };
}

/** System prompt lines for a language setting. */
export function languageLines(lang) {
  if (!lang) return [];
  return [getPrompt('lang.level').replace(/\{level\}/g, lang.level), getPrompt(lang.translate ? 'lang.translate.on' : 'lang.translate.off')];
}

/**
 * Model and reasoning effort for a text request.
 * effort null: existing logic ('none', retry with 'low' on 400; photo: model default).
 */
export function textModelFor({ settings, mode, hasImage, thinking, model }) {
  if (mode.thinking && thinking && thinking !== 'normal' && THINKING[thinking]) {
    const t = THINKING[thinking];
    return { model: settings.models[t.model], effort: t.effort, fallback: false };
  }
  if (mode.thinking && model && !hasImage) {
    return { model, effort: 'none', fallback: true };
  }
  return { model: effectiveModel(hasImage ? 'vision' : mode.modelKey, settings), effort: reasoningFor({ hasImage }), fallback: true };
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
 * @param {string} [o.editBlobId]   Malen: dieses gemalte Bild soll verändert werden
 * @param {boolean} [o.asImage]     assistant chat: create an image ("Bild erstellen")
 * @param {string} [o.thinking]     assistant chat: 'normal' | 'deep' | 'expert' (default: chat.thinking)
 * @param {string} [o.model]        assistant chat: model override (default: chat.model)
 * @param {object} [o.language]     language tiles: { level, translate } (default: saved pref)
 * @param {(ev: {type, message}) => void} [o.onUpdate]
 *        type: 'user' (Kind-Nachricht gespeichert), 'start' (Antwort beginnt),
 *              'delta' (neuer Text), 'end' (fertig, abgebrochen oder Fehler)
 * @returns {{ abort: () => void, done: Promise<object> }}  done liefert die finale KI-Nachricht
 */
export function sendMessage({ chat, text, images = [], editBlobId = null, asImage = false, thinking, model, language, onUpdate = () => {} }) {
  const controller = new AbortController();
  const done = run({ chat, text, images, editBlobId, asImage, thinking, model, language, onUpdate, signal: controller.signal });
  return { abort: () => controller.abort(), done };
}

async function run({ chat, text, images, editBlobId, asImage, thinking, model: modelOverride, language, onUpdate, signal }) {
  const settings = getSettings();
  const mode = getMode(chat.modeId);
  if (!mode || !mode.enabled) throw new Error('Modus nicht verfügbar');
  if (mode.transport !== 'chat' && mode.transport !== 'image') throw new Error('Unbekannter Transport: ' + mode.transport);
  // "Bild erstellen" in the assistant chat goes through the painting path.
  const painting = mode.transport === 'image' || Boolean(asImage && mode.imageButton);

  // 1. Nachricht des Kindes speichern
  const parts = [];
  const clean = String(text || '').trim();
  if (clean) parts.push({ type: 'text', text: clean });
  if (mode.capabilities.imageIn) {
    for (const blob of images) parts.push({ type: 'image_in', blobId: await store.putBlob(blob) });
  }
  // Malen: Verweis auf das Bild, das verändert werden soll (wird im Verlauf als Vorschau gezeigt).
  if (painting && editBlobId) parts.push({ type: 'image_ref', blobId: editBlobId });
  if (!parts.length) throw new Error('Leere Nachricht');

  const history = await store.getMessages(chat.id);
  const userMsg = await store.addMessage(chat.id, { role: 'user', parts });
  if (!history.length && !chat.titleCustom) {
    const fallback = painting ? 'Bild' : 'Foto-Frage';
    await store.updateChat(chat.id, { title: store.titleFromText(clean || fallback) });
  }
  onUpdate({ type: 'user', message: userMsg });

  // 2. Platzhalter für die Antwort
  let reply = await store.addMessage(chat.id, {
    role: 'assistant',
    parts: painting ? [] : [{ type: 'text', text: '' }],
    status: 'streaming',
    meta: painting ? { painting: true } : undefined,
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
  if (painting) {
    const paintMode = mode.transport === 'image' ? mode : getMode('paint');
    return paint({ settings, mode: paintMode, userMsg, clean, signal, finish });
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
    extraLines: languageLines(languageFor(mode, settings.profile, language)),
  });
  const choice = textModelFor({
    settings,
    mode,
    hasImage,
    thinking: thinking || chat.thinking,
    model: modelOverride === undefined ? chat.model : modelOverride,
  });
  const model = choice.model;

  // 4. Streamen, regelmäßig zwischenspeichern
  let lastPersist = Date.now();
  const live = (t) => ({ ...reply, parts: [{ type: 'text', text: t }] });
  // Zeitmessung für die Eltern-Diagnose: Wo geht die Wartezeit hin?
  const t0 = performance.now();
  let firstTokenAt = 0;
  let attempts = 0;
  const attempt = (reasoningEffort) => {
    attempts++;
    return streamChat({
      apiKey: settings.apiKey,
      model,
      messages,
      maxTokens: settings.limits.maxTokens,
      reasoningEffort,
      signal,
      onDelta: (_d, full) => {
        if (!firstTokenAt) firstTokenAt = performance.now();
        onUpdate({ type: 'delta', message: live(full) });
        if (Date.now() - lastPersist > PERSIST_EVERY_MS) {
          lastPersist = Date.now();
          store.updateMessage(reply.id, { parts: [{ type: 'text', text: full }] }).catch(() => {});
        }
      },
    });
  };

  try {
    const effort = choice.effort;
    let res;
    try {
      res = await attempt(effort);
    } catch (e) {
      // Manche Modelle (z. B. gpt-6.2-sol) erlauben kein Abschalten. Wählt
      // openrouter/auto so eins, lehnt es 'none' vor dem ersten Token ab (400).
      if (!(choice.fallback && effort === 'none' && e instanceof ApiError && e.status === 400 && !e.partialText)) throw e;
      res = await attempt('low');
    }
    const u = res.usage || {};
    setLastRequest({
      requested: model,
      used: res.model || null,
      attempts,
      firstTokenMs: firstTokenAt ? Math.round(firstTokenAt - t0) : null,
      totalMs: Math.round(performance.now() - t0),
      outputTokens: u.completion_tokens ?? null,
      reasoningTokens: (u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens) ?? null,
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

/**
 * Nachdenken für Text-Antworten.
 * - Text: 'none'. GPT-6 Luna/Terra denken sonst standardmäßig auf mittlerer
 *   Stufe nach (spürbar langsam bei einfachen Fragen); Claude Haiku erlaubt
 *   'none' ebenfalls. Achtung: 'low' wäre bei Claude ein EINschalter mit
 *   mind. 1024 Tokens Budget (Live-Test: Geschichte abgeschnitten).
 * - Foto: Standard des Modells (gpt-6.2-sol erlaubt kein Abschalten und hat
 *   mit dem Standard Handschrift zuverlässig gelesen).
 */
export function reasoningFor({ hasImage }) {
  return hasImage ? undefined : 'none';
}

/**
 * Format aus dem Wunsch: Das Kind schreibt einfach „im Querformat“ o. Ä.
 * Bewusst nur eindeutige Wörter („hoch“ allein steckt z. B. in „hoch oben“).
 * Werte, die sowohl MAI als auch Gemini-Bildmodelle akzeptieren.
 */
export function aspectFromWish(text, model = '') {
  const t = String(text || '').toLowerCase();
  if (/querformat|quer-format|breitbild|panorama|landscape/.test(t)) return '16:9';
  if (/hochformat|hoch-format|hochkant|portrait/.test(t)) return '3:4';
  if (/quadratisch|quadrat\b|square/.test(t)) return '1:1';
  // Sonst wählt das Modell. „auto“ steht nur bei MAI in der Liste erlaubter
  // Werte; Gemini-Modelle bekommen gar keine Angabe (dort wählt das Modell ohnehin).
  return model.startsWith('microsoft/') ? 'auto' : undefined;
}

/**
 * Malen: ein Bild pro Nachricht. Standard ist immer ein NEUES Bild. Vorlagen nur,
 * wenn das Kind sie ausdrücklich wählt: „Dieses Bild ändern“ (image_ref) oder ein
 * eigenes Foto (image_in). Früher wurde automatisch das letzte Bild mitgeschickt;
 * dann veränderte auch ein ganz neuer Wunsch das alte Bild.
 */
async function paint({ settings, mode, userMsg, clean, signal, finish }) {
  const model = effectiveModel(mode.modelKey, settings);
  if (imagesLeftToday() <= 0) {
    return finish({ status: 'error', parts: [], meta: { errorKind: 'imageLimit' } });
  }
  const editIds = userMsg.parts.filter((p) => p.type === 'image_ref').map((p) => p.blobId);
  const uploaded = userMsg.parts.filter((p) => p.type === 'image_in').map((p) => p.blobId);
  const refIds = [...editIds, ...uploaded];
  const references = [];
  for (const id of refIds) {
    const b = await store.getBlob(id);
    if (b) references.push(await blobToDataUrl(b));
  }
  const name = settings.profile.name || 'das Kind';
  const wish = clean || 'Mach aus der Vorlage ein schönes, buntes Bild.';
  let how = '';
  if (editIds.length && references.length) {
    how = '\nÄndere das (erste) mitgeschickte Bild so, wie es der Wunsch sagt. Behalte alles andere bei, auch den Stil.';
    if (references.length > 1) how += ' Die weiteren Bilder sind nur Ideen oder Vorlagen.';
  } else if (references.length) {
    how = '\nNutze das mitgeschickte Bild als Vorlage.';
  }
  const rules = [getPrompt(mode.promptKey), getPrompt('paint.' + settings.profile.ageGroup)]
    .map((t) => fillPlaceholders(t, settings.profile).trim())
    .filter(Boolean)
    .join('\n');
  const prompt = `${rules}\n\nWunsch von ${name}: ${wish}${how}`;
  try {
    const res = await generateImage({ apiKey: settings.apiKey, model, prompt, references, aspectRatio: aspectFromWish(clean, model), signal });
    if (res.aborted) return finish({ status: 'aborted', parts: [], meta: { model } });
    const blobId = await store.putBlob(res.blob);
    countImage();
    return finish({ status: 'done', parts: [{ type: 'image_out', blobId }], meta: { model, cost: res.cost, provider: res.provider } });
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError('unknown', { detail: String(e && e.message) });
    setLastError({ kind: err.kind, status: err.status, detail: err.detail, model });
    return finish({ status: 'error', parts: [], meta: { errorKind: err.kind, model } });
  }
}

/** Hinweistext, der unter einer KI-Nachricht angezeigt werden soll (oder ''). */
export function noteFor(message) {
  if (message.status === 'error') return errorTextFor((message.meta && message.meta.errorKind) || 'unknown');
  if (message.status === 'aborted') return texts().status.aborted;
  if (message.meta && message.meta.truncated) return texts().status.truncated;
  return '';
}

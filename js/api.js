// OpenRouter-Client: Streaming, Abbruch, Fehler-Mapping.
// Referenz: https://openrouter.ai/docs/api/reference/streaming
//           https://openrouter.ai/docs/api/reference/errors-and-debugging

import { APP } from './config.js';
import { texts } from './texts.js';

/**
 * Fehlerart -> kindgerechter Text aus texts.js.
 * kind: auth | credits | budget | blocked | busy | unavailable | offline |
 *       tooLong | image | imageBlocked | imageLimit | config | unknown
 */
export class ApiError extends Error {
  constructor(kind, { status = 0, detail = '', partialText = '', metadata = null } = {}) {
    super(detail || kind);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.detail = detail; // technisch, nur für die Eltern-Diagnose
    this.partialText = partialText; // bis zum Fehler gestreamter Text
    this.metadata = metadata;
  }

  get userMessage() {
    const map = { config: 'auth' };
    const t = texts();
    return t.errors[map[this.kind] || this.kind] || t.errors.unknown;
  }
}

const IMAGE_ERRORS = new Set([
  'invalid_image',
  'image_too_large',
  'image_too_small',
  'unsupported_image_format',
  'image_not_found',
  'image_download_failed',
]);

const BUDGET_SOURCES = new Set([
  'openrouter_guardrail_budget',
  'openrouter_workspace_budget',
  'openrouter_key_limit',
]);

/**
 * Ordnet einen OpenRouter-Fehler einer Fehlerart zu.
 * @param {number} status HTTP-Status bzw. error.code bei Fehlern im Stream
 * @param {object|null} error das `error`-Objekt aus der Antwort
 */
export function classifyError(status, error) {
  const md = (error && error.metadata) || {};
  const type = md.error_type || '';
  const msg = String((error && error.message) || '');

  if (IMAGE_ERRORS.has(type)) return 'image';
  if (type === 'context_length_exceeded' || type === 'payload_too_large' || status === 413) return 'tooLong';

  switch (status) {
    case 401:
      return 'auth';
    case 402:
      // Laufende Anfragen halten kurz Guthaben fest (v. a. bei Bildern): vorübergehend.
      if (md.limit_source === 'openrouter_in_flight_budget') return 'busy';
      return 'credits';
    case 403:
      if (BUDGET_SOURCES.has(md.limit_source) || /budget limit exceeded/i.test(msg)) return 'budget';
      return 'blocked'; // Moderation, Guardrail, Refusal, Modell nicht freigegeben
    case 404:
      return 'config'; // z. B. Modell-Slug existiert nicht
    case 408:
    case 502:
    case 503:
    case 504:
      return 'unavailable';
    case 429:
      return 'busy';
    default:
      if (status >= 500) return 'unavailable';
      if (status === 400 && /model/i.test(msg)) return 'config';
      return 'unknown';
  }
}

function errorFrom(status, error, partialText = '') {
  const detail = `${status} ${(error && error.message) || ''}`.trim();
  return new ApiError(classifyError(status, error), {
    status,
    detail,
    partialText,
    metadata: (error && error.metadata) || null,
  });
}

/** Header für alle Anfragen. */
export function buildHeaders(apiKey) {
  const loc = globalThis.location;
  const referer = loc && /^https?:$/.test(loc.protocol) ? loc.origin + loc.pathname : 'https://localhost/';
  return {
    Authorization: 'Bearer ' + apiKey,
    'Content-Type': 'application/json',
    'HTTP-Referer': referer,
    'X-OpenRouter-Title': APP.name,
    // Neue App nicht in den öffentlichen OpenRouter-Rankings listen.
    'X-OpenRouter-App-Visibility': 'hidden',
  };
}

/**
 * Inkrementeller SSE-Parser. feed() liefert die fertigen `data`-Payloads.
 * Kommentare (": OPENROUTER PROCESSING") werden ignoriert, mehrzeilige
 * data-Felder zusammengefügt.
 */
export class SseParser {
  constructor() {
    this.buf = '';
    this.data = [];
  }

  feed(chunk) {
    this.buf += chunk;
    const events = [];
    let nl;
    while ((nl = this.buf.search(/\r\n|\r|\n/)) >= 0) {
      const line = this.buf.slice(0, nl);
      const sepLen = this.buf.startsWith('\r\n', nl) ? 2 : 1;
      // Ein einzelnes \r am Pufferende könnte zu \r\n gehören: auf mehr warten.
      if (this.buf[nl] === '\r' && nl + 1 === this.buf.length) break;
      this.buf = this.buf.slice(nl + sepLen);

      if (line === '') {
        if (this.data.length) events.push(this.data.join('\n'));
        this.data = [];
      } else if (line.startsWith(':')) {
        // Kommentar
      } else if (line.startsWith('data:')) {
        this.data.push(line.slice(5).replace(/^ /, ''));
      }
      // andere Felder (event:, id:, retry:) werden nicht benötigt
    }
    return events;
  }

  /** Rest am Streamende (falls die letzte Leerzeile fehlt). */
  flush() {
    const events = this.feed('\n\n');
    this.buf = '';
    return events;
  }
}

async function readErrorBody(res) {
  try {
    const j = await res.json();
    return j && j.error ? j.error : { message: JSON.stringify(j).slice(0, 300) };
  } catch {
    return { message: res.statusText };
  }
}

function isAbort(e) {
  return e && (e.name === 'AbortError' || e.name === 'RequestAbortedError');
}

/**
 * Streamt eine Chat-Antwort.
 *
 * @param {object} o
 * @param {string} o.apiKey
 * @param {string} o.model
 * @param {Array}  o.messages      OpenAI-/OpenRouter-Format
 * @param {number} o.maxTokens
 * @param {string} [o.reasoningEffort] z. B. 'none' (aus) oder 'low'; weglassen = Standard des Modells
 * @param {AbortSignal} [o.signal]
 * @param {(delta: string, full: string) => void} [o.onDelta]
 * @param {Function} [o.fetchImpl] nur für Tests
 * @returns {Promise<{text, finishReason, aborted, model, usage}>}
 * @throws {ApiError} bei Fehlern (partialText enthält bereits Empfangenes)
 */
export async function streamChat({ apiKey, model, messages, maxTokens, reasoningEffort, signal, onDelta, fetchImpl }) {
  const doFetch = fetchImpl || globalThis.fetch.bind(globalThis);
  const body = {
    model,
    messages,
    stream: true,
    max_tokens: maxTokens,
    // Schnellsten Anbieter wählen. Live-Test (Luna, „How are you?“): Standard-
    // Routing 5,7–9,3 s, mit sort: 'latency' 1,7 s. Gilt auch nach openrouter/auto.
    provider: { sort: 'latency' },
  };
  // Nachdenken steuern (Hintergrund in chat-service.js, reasoningFor). Denkschritte
  // werden nie angezeigt, weil unten nur `delta.content` gelesen wird.
  if (reasoningEffort) body.reasoning = { effort: reasoningEffort, exclude: true };

  let res;
  try {
    res = await doFetch(APP.apiBase + '/chat/completions', {
      method: 'POST',
      headers: buildHeaders(apiKey),
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (isAbort(e)) return { text: '', finishReason: null, aborted: true, model: null, usage: null };
    throw new ApiError('offline', { detail: String(e && e.message) });
  }

  if (!res.ok) throw errorFrom(res.status, await readErrorBody(res));

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  let text = '';
  let finishReason = null;
  let usedModel = null;
  let usage = null;
  let done = false;

  const handle = (payload) => {
    if (payload === '[DONE]') {
      done = true;
      return;
    }
    let obj;
    try {
      obj = JSON.parse(payload);
    } catch {
      return; // unbekanntes Fragment ignorieren
    }
    if (obj.error) {
      throw errorFrom(Number(obj.error.code) || 500, obj.error, text);
    }
    if (obj.model) usedModel = obj.model;
    if (obj.usage) usage = obj.usage;
    const ch = obj.choices && obj.choices[0];
    if (!ch) return;
    const delta = ch.delta && typeof ch.delta.content === 'string' ? ch.delta.content : '';
    if (delta) {
      text += delta;
      if (onDelta) onDelta(delta, text);
    }
    if (ch.finish_reason) finishReason = ch.finish_reason;
  };

  try {
    while (!done) {
      const { value, done: eof } = await reader.read();
      if (eof) {
        decoder.decode();
        parser.flush().forEach(handle);
        break;
      }
      parser.feed(decoder.decode(value, { stream: true })).forEach(handle);
    }
  } catch (e) {
    // cancel() liefert ein Promise, das bei bereits fehlerhaftem Stream ablehnt.
    reader.cancel().catch(() => {});
    if (isAbort(e)) return { text, finishReason, aborted: true, model: usedModel, usage };
    if (e instanceof ApiError) throw e;
    throw new ApiError('offline', { detail: String(e && e.message), partialText: text });
  }

  if (finishReason === 'error') {
    throw new ApiError('unavailable', { detail: 'finish_reason=error', partialText: text });
  }
  if (finishReason === 'content_filter' && !text.trim()) {
    throw new ApiError('blocked', { status: 403, detail: 'finish_reason=content_filter' });
  }

  return { text, finishReason, aborted: false, model: usedModel, usage };
}

/**
 * Key-Info für den Verbindungstest im Elternbereich.
 * @returns {Promise<{label, remainingUsd, limitUsd, resetInterval, resetsAt, usageMonthly}>}
 */
export async function getKeyInfo(apiKey, { fetchImpl, signal } = {}) {
  const doFetch = fetchImpl || globalThis.fetch.bind(globalThis);
  let res;
  try {
    res = await doFetch(APP.apiBase + '/key', {
      headers: { Authorization: 'Bearer ' + apiKey },
      signal,
    });
  } catch (e) {
    throw new ApiError('offline', { detail: String(e && e.message) });
  }
  if (!res.ok) throw errorFrom(res.status, await readErrorBody(res));
  const { data } = await res.json();
  const eb = data.effective_budget || null;
  return {
    label: data.label,
    remainingUsd: eb ? eb.remaining_usd : data.limit_remaining,
    limitUsd: eb ? eb.limit_usd : data.limit,
    resetInterval: eb ? eb.reset_interval : data.limit_reset,
    resetsAt: eb ? eb.resets_at : null,
    usageMonthly: data.usage_monthly,
    raw: data,
  };
}

/**
 * Malt ein Bild über die Image-API (kein Streaming, Abrechnung nur bei Erfolg).
 * Referenz: https://openrouter.ai/docs/guides/overview/multimodal/image-generation
 *
 * @param {object} o
 * @param {string} o.apiKey
 * @param {string} o.model
 * @param {string} o.prompt
 * @param {string[]} [o.references] Vorlagen als Data-URLs
 * @param {string} [o.aspectRatio] z. B. '16:9', '3:4', '1:1', 'auto'
 * @param {AbortSignal} [o.signal]
 * @param {Function} [o.fetchImpl] nur für Tests
 * @returns {Promise<{blob: Blob|null, aborted: boolean, cost: number|null, provider: string|null}>}
 * @throws {ApiError}
 */
export async function generateImage({ apiKey, model, prompt, references = [], aspectRatio, signal, fetchImpl }) {
  const doFetch = fetchImpl || globalThis.fetch.bind(globalThis);
  // Keine Größenangaben: Die Modelle wählen ihren Standard (Gemini: 1K), und
  // nicht jedes Modell akzeptiert dieselben Felder.
  const body = { model, prompt, n: 1 };
  if (aspectRatio) body.aspect_ratio = aspectRatio;
  if (references.length) {
    body.input_references = references.map((url) => ({ type: 'image_url', image_url: { url } }));
  }
  let res;
  try {
    res = await doFetch(APP.apiBase + '/images', {
      method: 'POST',
      headers: buildHeaders(apiKey),
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (isAbort(e)) return { blob: null, aborted: true, cost: null, provider: null };
    throw new ApiError('offline', { detail: String(e && e.message) });
  }
  if (!res.ok) {
    const error = await readErrorBody(res);
    const err = errorFrom(res.status, error);
    // Abgelehnte Bildwünsche (Moderation) bekommen einen eigenen Text.
    const msg = String((error && error.message) || '');
    if (err.kind === 'blocked' || (res.status === 400 && /safety|policy|moderat|prohibit|blocked|inappropriate/i.test(msg))) {
      err.kind = 'imageBlocked';
    }
    throw err;
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    if (isAbort(e)) return { blob: null, aborted: true, cost: null, provider: null };
    throw new ApiError('unavailable', { detail: 'Antwort nicht lesbar' });
  }
  const item = json && Array.isArray(json.data) ? json.data[0] : null;
  const cost = json && json.usage && typeof json.usage.cost === 'number' ? json.usage.cost : null;
  const provider = (res.headers && res.headers.get && res.headers.get('X-Provider-Name')) || null;
  if (!item || (!item.b64_json && !item.url)) {
    throw new ApiError('imageBlocked', { status: res.status, detail: 'Keine Bilddaten in der Antwort' });
  }
  let blob;
  if (item.b64_json) {
    blob = base64ToBlob(item.b64_json, item.media_type || 'image/png');
  } else {
    const r = await doFetch(item.url, { signal });
    if (!r.ok) throw new ApiError('unavailable', { status: r.status, detail: 'Bild-Download fehlgeschlagen' });
    blob = await r.blob();
  }
  return { blob, aborted: false, cost, provider };
}

function base64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

// Browser-Tests für die Kernmodule. Öffnen über einen lokalen Server:
//   python3 -m http.server 8000   ->  http://localhost:8000/tests/
// Es werden keine echten API-Anfragen gestellt (fetch wird simuliert).

import { renderBlocks } from '../js/markdown.js';
import { SseParser, classifyError, streamChat, getKeyInfo, generateImage, ApiError, buildHeaders } from '../js/api.js';
import { buildRequestMessages, buildSystemPrompt, fillPlaceholders } from '../js/context.js';
import * as settings from '../js/settings.js';
import * as store from '../js/store.js';
import { fitSize, compressImage, validateFile } from '../js/images.js';
import { getMode, enabledModes, MODES, tilesFor } from '../js/modes.js';
import { DEFAULT_PROMPTS } from '../js/prompts.js';
import { TEXTS, textsFor } from '../js/texts.js';
import * as chatService from '../js/chat-service.js';
import { easterSunday, firstAdvent, mothersDay, seasonFor, seasonImage, seasonLabel, HOLIDAYS } from '../js/seasons.js';
import { isSeasonVisualOn } from '../js/ui/season.js';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function assert(cond, msg = 'Bedingung nicht erfüllt') {
  if (!cond) throw new Error(msg);
}
function eq(a, b, msg = '') {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg}\n  erwartet: ${B}\n  erhalten: ${A}`);
}
function html(md) {
  const d = document.createElement('div');
  d.appendChild(renderBlocks(md));
  return d.innerHTML;
}

// In-Memory-Storage statt localStorage
function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

// Simulierte fetch-Antwort mit SSE-Stream in beliebigen Stücken
function sseResponse(chunks, { status = 200, delayMs = 0 } = {}) {
  const enc = new TextEncoder();
  return (url, init) => {
    const body = new ReadableStream({
      async start(ctrl) {
        for (const c of chunks) {
          if (init && init.signal && init.signal.aborted) break;
          if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
          if (init && init.signal && init.signal.aborted) {
            ctrl.error(new DOMException('Aborted', 'AbortError'));
            return;
          }
          ctrl.enqueue(enc.encode(c));
        }
        ctrl.close();
      },
    });
    // Eigenes Response-Objekt: Fehler im Stream (Abbruch) sollen wie bei
    // echtem fetch direkt beim Leser ankommen.
    return Promise.resolve({ ok: status >= 200 && status < 300, status, statusText: '', body, json: async () => ({}) });
  };
}
function jsonResponse(obj, status) {
  return () => Promise.resolve(new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } }));
}
const chunk = (content, extra = {}) =>
  'data: ' + JSON.stringify({ model: 'test/model', choices: [{ index: 0, delta: { content }, ...extra }] }) + '\n\n';

// ---------------- Markdown ----------------

test('Markdown: fett, kursiv, Code, durchgestrichen', () => {
  eq(html('a **b** *c* `d` ~~e~~'), '<p>a <strong>b</strong> <em>c</em> <code>d</code> <del>e</del></p>');
});

test('Markdown: HTML wird nie interpretiert (XSS)', () => {
  const out = html('<img src=x onerror=alert(1)> **<script>alert(1)</script>**');
  assert(!out.includes('<img'), 'img-Tag erzeugt');
  assert(!out.includes('<script'), 'script-Tag erzeugt');
  assert(out.includes('&lt;img'), 'nicht escaped');
});

test('Markdown: javascript:-Links werden nicht verlinkt', () => {
  const out = html('[klick](javascript:alert(1)) [ok](https://example.org)');
  assert(!out.includes('javascript:'), out);
  assert(out.includes('href="https://example.org"'), out);
  assert(out.includes('rel="noopener noreferrer"'), out);
});

test('Markdown: Listen, auch verschachtelt und nummeriert', () => {
  eq(html('- a\n- b\n  - c\n- d'), '<ul><li>a</li><li>b<ul><li>c</li></ul></li><li>d</li></ul>');
  eq(html('1. x\n2. y'), '<ol><li>x</li><li>y</li></ol>');
  eq(html('3. x\n4. y'), '<ol start="3"><li>x</li><li>y</li></ol>');
});

test('Markdown: Absatz mit Zeilenumbruch, Überschrift, Zitat, Linie', () => {
  eq(html('Zeile 1\nZeile 2\n\n# Titel\n> Zitat\n\n---'), '<p>Zeile 1<br>Zeile 2</p><h3>Titel</h3><blockquote><p>Zitat</p></blockquote><hr>');
});

test('Markdown: Codeblock (auch unvollständig beim Streamen)', () => {
  eq(html('```js\nlet a = "<b>";\n```'), '<pre><code data-lang="js">let a = "&lt;b&gt;";</code></pre>');
  eq(html('```\nhalb'), '<pre><code>halb</code></pre>');
});

test('Markdown: Tabelle', () => {
  eq(
    html('| A | B |\n|---|---|\n| 1 | **2** |'),
    '<div class="md-table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><strong>2</strong></td></tr></tbody></table></div>',
  );
});

test('Markdown: Mathe mit Sternchen bleibt lesbar', () => {
  eq(html('2 * 3 * 4 = 24'), '<p>2 * 3 * 4 = 24</p>');
  eq(html('snake_case_name'), '<p>snake_case_name</p>');
});

// ---------------- SSE & API ----------------

test('SSE: Kommentare, Teilstücke, CRLF, mehrzeilige Daten', () => {
  const p = new SseParser();
  let ev = [];
  ev = ev.concat(p.feed(': OPENROUTER PROCESSING\n\nda'));
  ev = ev.concat(p.feed('ta: {"a":1}\r'));
  ev = ev.concat(p.feed('\n\r\ndata: x\ndata: y\n\n'));
  ev = ev.concat(p.feed('data: [DONE]'));
  ev = ev.concat(p.flush());
  eq(ev, ['{"a":1}', 'x\ny', '[DONE]']);
});

test('Fehler-Mapping nach OpenRouter-Doku', () => {
  eq(classifyError(401, { message: 'User not found.' }), 'auth');
  eq(classifyError(402, {}), 'credits');
  eq(classifyError(403, { message: 'Budget limit exceeded (weekly limit).', metadata: { limit_source: 'openrouter_guardrail_budget' } }), 'budget');
  eq(classifyError(403, { metadata: { limit_source: 'openrouter_key_limit' } }), 'budget');
  eq(classifyError(403, { message: 'Request blocked', metadata: { reasons: ['x'] } }), 'blocked');
  eq(classifyError(429, {}), 'busy');
  eq(classifyError(502, {}), 'unavailable');
  eq(classifyError(503, {}), 'unavailable');
  eq(classifyError(400, { metadata: { error_type: 'context_length_exceeded' } }), 'tooLong');
  eq(classifyError(400, { metadata: { error_type: 'invalid_image' } }), 'image');
  eq(classifyError(404, {}), 'config');
  eq(new ApiError('budget').userMessage, TEXTS.errors.budget);
  eq(new ApiError('config').userMessage, TEXTS.errors.auth);
});

test('Header: Attribution, App versteckt, Key', () => {
  const h = buildHeaders('sk-test');
  eq(h.Authorization, 'Bearer sk-test');
  eq(h['X-OpenRouter-Title'], 'Kinder-KI');
  eq(h['X-OpenRouter-App-Visibility'], 'hidden');
  assert(h['HTTP-Referer'].startsWith('http'), h['HTTP-Referer']);
});

test('Streaming: Text wird zusammengesetzt, Kommentare ignoriert', async () => {
  const deltas = [];
  let sentBody = null;
  const fetchImpl = (url, init) => {
    sentBody = JSON.parse(init.body);
    return sseResponse([': OPENROUTER PROCESSING\n\n', chunk('Hal'), chunk('lo ') + chunk('Welt'), chunk('', { finish_reason: 'stop' }), 'data: [DONE]\n\n'])(url, init);
  };
  const r = await streamChat({ apiKey: 'k', model: 'openrouter/auto', messages: [], maxTokens: 50, onDelta: (d) => deltas.push(d), fetchImpl });
  eq(r.text, 'Hallo Welt');
  eq(r.finishReason, 'stop');
  eq(r.aborted, false);
  eq(deltas, ['Hal', 'lo ', 'Welt']);
  eq(sentBody.stream, true);
  eq(sentBody.max_tokens, 50);
});

test('Streaming: HTTP-Fehler wird zu ApiError', async () => {
  try {
    await streamChat({ apiKey: 'k', model: 'm', messages: [], maxTokens: 5, fetchImpl: jsonResponse({ error: { code: 401, message: 'User not found.' } }, 401) });
    throw new Error('kein Fehler');
  } catch (e) {
    assert(e instanceof ApiError, String(e));
    eq(e.kind, 'auth');
  }
});

test('Streaming: Fehler mitten im Stream behält Teiltext', async () => {
  const errChunk = 'data: ' + JSON.stringify({ error: { code: 403, message: 'flagged', metadata: { error_type: 'content_policy_violation' } }, choices: [{ delta: { content: '' }, finish_reason: 'error' }] }) + '\n\n';
  try {
    await streamChat({ apiKey: 'k', model: 'm', messages: [], maxTokens: 5, fetchImpl: sseResponse([chunk('Teil'), errChunk]) });
    throw new Error('kein Fehler');
  } catch (e) {
    eq(e.kind, 'blocked');
    eq(e.partialText, 'Teil');
  }
});

test('Streaming: Abbruch liefert Teilantwort', async () => {
  const ctrl = new AbortController();
  const chunks = [chunk('A'), chunk('B'), chunk('C'), chunk('D')];
  const p = streamChat({
    apiKey: 'k', model: 'm', messages: [], maxTokens: 5, signal: ctrl.signal,
    fetchImpl: sseResponse(chunks, { delayMs: 30 }),
    onDelta: (_d, full) => { if (full === 'AB') ctrl.abort(); },
  });
  const r = await p;
  eq(r.aborted, true);
  eq(r.text, 'AB');
});

test('Streaming: offline', async () => {
  try {
    await streamChat({ apiKey: 'k', model: 'm', messages: [], maxTokens: 5, fetchImpl: () => Promise.reject(new TypeError('Failed to fetch')) });
    throw new Error('kein Fehler');
  } catch (e) {
    eq(e.kind, 'offline');
  }
});

test('Key-Info: Budget aus effective_budget', async () => {
  const info = await getKeyInfo('k', {
    fetchImpl: jsonResponse({ data: { label: 'x', limit: 5, limit_remaining: 4, limit_reset: 'monthly', usage_monthly: 1, effective_budget: { limit_usd: 3, remaining_usd: 2.5, reset_interval: 'weekly', resets_at: '2026-12-21T00:00:00.000Z' } } }, 200),
  });
  eq([info.limitUsd, info.remainingUsd, info.resetInterval], [3, 2.5, 'weekly']);
});

// ---------------- Kontext ----------------

const profile = { name: 'Mia', ageGroup: 'kind', age: 10 };
const limits = { contextMessages: 12, imageTurns: 2, maxTokens: 100 };
const getPromptDefault = (k) => DEFAULT_PROMPTS[k] || '';
const msg = (role, text, extra = {}) => ({ role, status: 'done', parts: text == null ? [] : [{ type: 'text', text }], ...extra });

test('System-Prompt: Basis + Alter + Modus, Platzhalter ersetzt', () => {
  const sp = buildSystemPrompt({ getPrompt: getPromptDefault, profile, mode: getMode('homework') });
  assert(sp.includes('Mia, 10 Jahre'), sp.slice(0, 80));
  assert(sp.includes('Modus: Hausaufgaben-Hilfe'));
  assert(!sp.includes('{name}'));
  eq(fillPlaceholders('{name}/{alter}', { name: '', age: 14 }), 'du/14');
});

test('Kontext: Limit, Start mit Kind, Fehler ausgelassen', async () => {
  const messages = [msg('user', 'u1'), msg('assistant', 'a1'), msg('user', 'u2'), msg('assistant', 'kaputt', { status: 'error' }), msg('assistant', 'a2'), msg('user', 'u3')];
  const r = await buildRequestMessages({ messages, mode: getMode('chat'), profile, limits: { ...limits, contextMessages: 4 }, getPrompt: getPromptDefault, resolveImage: async () => null });
  eq(r.messages.slice(1).map((m) => m.content), ['u2', 'a2', 'u3']);
  eq(r.messages[0].role, 'system');
});

test('Kontext: Fotos nur in den letzten Runden, danach Platzhalter', async () => {
  const img = (t) => ({ role: 'user', status: 'done', parts: [{ type: 'text', text: t }, { type: 'image_in', blobId: 'b-' + t }] });
  const messages = [img('alt'), msg('assistant', 'x'), msg('user', 'q2'), msg('assistant', 'y'), msg('user', 'q3'), msg('assistant', 'z'), img('neu')];
  const r = await buildRequestMessages({ messages, mode: getMode('homework'), profile, limits, getPrompt: getPromptDefault, resolveImage: async (id) => 'data:image/jpeg;base64,' + id });
  const first = r.messages[1];
  const last = r.messages[r.messages.length - 1];
  eq(first.content, 'alt\n' + TEXTS.imageContextPlaceholder, 'altes Foto');
  eq(last.content[0], { type: 'text', text: 'neu' });
  eq(last.content[1], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,b-neu' } });
  eq(r.hasImage, true);
});

test('Kontext: Modus ohne Foto-Fähigkeit schickt keine Bilder', async () => {
  const messages = [{ role: 'user', status: 'done', parts: [{ type: 'text', text: 'hi' }, { type: 'image_in', blobId: 'b' }] }];
  const r = await buildRequestMessages({ messages, mode: getMode('writing'), profile, limits, getPrompt: getPromptDefault, resolveImage: async () => 'data:x' });
  eq(r.hasImage, false);
});

// ---------------- Modi ----------------

test('Modi: sieben aktiv, Malen über die Bild-API', () => {
  eq(enabledModes().map((m) => m.id), ['assistant', 'homework', 'writing', 'chat', 'english', 'paint', 'norsk']);
  const paint = getMode('paint');
  eq([paint.enabled, paint.transport, paint.capabilities.imageOut, paint.capabilities.imageIn], [true, 'image', true, true]);
  for (const m of MODES) assert(DEFAULT_PROMPTS[m.promptKey], 'Prompt fehlt: ' + m.promptKey);
});

// ---------------- Bilder malen ----------------

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('Bild-API: Anfrage, Base64-Bild, Kosten', async () => {
  let sent = null;
  const fetchImpl = (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers };
    return jsonResponse({ data: [{ b64_json: PNG_1PX, media_type: 'image/png' }], usage: { cost: 0.039 } }, 200)();
  };
  const r = await generateImage({ apiKey: 'k', model: 'google/x', prompt: 'Drache', references: ['data:image/jpeg;base64,AAA'], fetchImpl });
  assert(sent.url.endsWith('/images'), sent.url);
  eq(sent.body.model, 'google/x');
  eq(sent.body.n, 1);
  eq(sent.body.input_references, [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } }]);
  eq(sent.headers['X-OpenRouter-App-Visibility'], 'hidden');
  eq(r.blob.type, 'image/png');
  assert(r.blob.size > 50, 'Blob zu klein');
  eq(r.cost, 0.039);
});

test('Bild-API: Ablehnung, leere Antwort, Budget, vorübergehend', async () => {
  const kindOf = async (resp) => {
    try {
      await generateImage({ apiKey: 'k', model: 'm', prompt: 'p', fetchImpl: resp });
      return 'kein Fehler';
    } catch (e) {
      return e.kind;
    }
  };
  eq(await kindOf(jsonResponse({ error: { code: 403, message: 'Flagged by moderation' } }, 403)), 'imageBlocked');
  eq(await kindOf(jsonResponse({ error: { code: 400, message: 'Request blocked by safety filters' } }, 400)), 'imageBlocked');
  eq(await kindOf(jsonResponse({ data: [] }, 200)), 'imageBlocked');
  eq(await kindOf(jsonResponse({ error: { code: 403, message: 'x', metadata: { limit_source: 'openrouter_key_limit' } } }, 403)), 'budget');
  eq(await kindOf(jsonResponse({ error: { code: 402, message: 'x', metadata: { limit_source: 'openrouter_in_flight_budget' } } }, 402)), 'busy');
  eq(new ApiError('imageBlocked').userMessage, TEXTS.errors.imageBlocked);
});

test('Malen: Bild speichern, Tageslimit, Vorlage nur auf Wunsch', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Mia', ageGroup: 'kind', age: 10 }, limits: { imagesPerDay: 3 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = (url, init) => {
    bodies.push(JSON.parse(init.body));
    return jsonResponse({ data: [{ b64_json: PNG_1PX, media_type: 'image/png' }], usage: { cost: 0.04 } }, 200)();
  };
  try {
    eq(settings.imagesLeftToday(), 3);
    const chat = await chatService.startChat('paint');
    const r1 = await chatService.sendMessage({ chat, text: 'Ein grüner Drache' }).done;
    eq(r1.status, 'done');
    eq(r1.parts[0].type, 'image_out');
    assert(await store.getBlob(r1.parts[0].blobId), 'Bild nicht gespeichert');
    assert(bodies[0].prompt.includes('Ein grüner Drache') && bodies[0].prompt.includes('Keine echten Personen'), bodies[0].prompt);
    assert(bodies[0].prompt.includes('Kinderbuch') && !bodies[0].prompt.includes('Filmplakat'), 'Stil für Altersstufe kind');
    assert(!bodies[0].prompt.includes('{alter}') && bodies[0].prompt.includes('10 Jahre'), 'Platzhalter');
    eq(bodies[0].input_references, undefined, 'erstes Bild ohne Vorlage');
    eq(bodies[0].aspect_ratio, 'auto', 'MAI-Standard: Format wählt das Modell');
    eq((await store.getChat(chat.id)).title, 'Ein grüner Drache');
    eq(settings.imagesLeftToday(), 2);

    const r2 = await chatService.sendMessage({ chat, text: 'Mach ihn blau', editBlobId: r1.parts[0].blobId }).done;
    eq(r2.status, 'done');
    eq(bodies[1].input_references.length, 1, 'gewähltes Bild als Vorlage');
    assert(bodies[1].input_references[0].image_url.url.startsWith('data:image/png;base64,'));
    assert(bodies[1].prompt.includes('Ändere das (erste) mitgeschickte Bild'), bodies[1].prompt);
    const msgs = await store.getMessages(chat.id);
    eq(msgs[2].parts.map((p) => p.type), ['text', 'image_ref'], 'Verweis im Verlauf');
    eq(settings.imagesLeftToday(), 1);

    // Neuer Wunsch ohne „Dieses Bild ändern“: neues Bild, keine Vorlage
    const r3 = await chatService.sendMessage({ chat, text: 'Eine Geisterburg' }).done;
    eq(r3.status, 'done');
    eq(bodies[2].input_references, undefined, 'neuer Wunsch ohne Vorlage');
    eq(settings.imagesLeftToday(), 0);

    const r4 = await chatService.sendMessage({ chat, text: 'Noch eins' }).done;
    eq(r4.status, 'error');
    eq(chatService.noteFor(r4), TEXTS.errors.imageLimit);
    eq(bodies.length, 3, 'nach dem Limit keine Anfrage mehr');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Malen: Jugendliche bekommen eigenen Stil und gelockerte Grusel-Regel', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Lea', ageGroup: 'teen', age: 14 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  let body = null;
  globalThis.fetch = (url, init) => {
    body = JSON.parse(init.body);
    return jsonResponse({ data: [{ b64_json: PNG_1PX, media_type: 'image/png' }] }, 200)();
  };
  try {
    const chat = await chatService.startChat('paint');
    await chatService.sendMessage({ chat, text: 'Eine Geisterburg' }).done;
    assert(body.prompt.includes('Filmplakat') && body.prompt.includes('Halloween'), body.prompt);
    assert(!body.prompt.includes('Kinderbuch'), 'kein Kinder-Stil');
    assert(body.prompt.includes('Keine echten Personen'), 'Grundregeln bleiben');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Nachdenken: Text aus, Foto Standard, Fallback wenn Abschalten abgelehnt', async () => {
  eq(chatService.reasoningFor({ hasImage: false }), 'none');
  eq(chatService.reasoningFor({ hasImage: true }), undefined);
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Mia', age: 10 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    if (body.reasoning && body.reasoning.effort === 'none') {
      return jsonResponse({ error: { code: 400, message: 'Reasoning is mandatory for this endpoint and cannot be disabled.' } }, 400)();
    }
    return sseResponse([chunk('Hi', { finish_reason: 'stop' }), 'data: [DONE]\n\n'])(url, init);
  };
  try {
    const chat = await chatService.startChat('chat');
    const r = await chatService.sendMessage({ chat, text: 'Hallo' }).done;
    eq(r.status, 'done');
    eq(sent.map((b) => b.reasoning && b.reasoning.effort), ['none', 'low']);
    eq(sent[0].reasoning.exclude, true);
    eq(sent[0].provider, { sort: 'latency' }, 'schnellster Anbieter');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Malen: Format-Wörter im Wunsch', () => {
  const f = chatService.aspectFromWish;
  eq(f('Ein Drache im Querformat', 'microsoft/mai-image-2.7-flash'), '16:9');
  eq(f('Panorama vom Meer', 'google/gemini-nano-banana-3'), '16:9');
  eq(f('Ein Leuchtturm als Hochformat', 'x'), '3:4');
  eq(f('Bitte quadratisch', 'x'), '1:1');
  eq(f('Ein Vogel hoch oben am Himmel', 'microsoft/mai-image-2.7-flash'), 'auto', '„hoch“ allein ist kein Format');
  eq(f('Ein Vogel hoch oben am Himmel', 'google/gemini-nano-banana-3'), undefined);
});

test('Malen: Fehler vom Anbieter -> kindgerechte Meldung, zählt nicht', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Mia', ageGroup: 'kind', age: 10 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  globalThis.fetch = jsonResponse({ error: { code: 403, message: 'Flagged by moderation' } }, 403);
  try {
    const chat = await chatService.startChat('paint');
    const r = await chatService.sendMessage({ chat, text: 'etwas Verbotenes' }).done;
    eq(r.status, 'error');
    eq(chatService.noteFor(r), TEXTS.errors.imageBlocked);
    eq(settings.imagesLeftToday(), settings.getSettings().limits.imagesPerDay);
    assert(settings.getLastError().detail.includes('moderation'));
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------------- Einstellungen & PIN ----------------

test('Einstellungen: Defaults, Teil-Update, Limits begrenzt', () => {
  settings._setStorage(memStorage());
  const s = settings.getSettings();
  eq([s.models.chat, s.autoModels], ['openai/gpt-6-luna', false]);
  assert(!settings.isConfigured());
  settings.updateSettings({ apiKey: '  sk-1 ', profile: { name: 'Mia' }, limits: { maxTokens: 999999 } });
  const s2 = settings.getSettings();
  eq(s2.apiKey, 'sk-1');
  eq(s2.profile.ageGroup, 'kind');
  eq(s2.limits.maxTokens, 8000);
  eq(s2.limits.contextMessages, 12);
});

test('Einstellungen: leeres gespeichertes Modell fällt auf Standard zurück', () => {
  const mem = memStorage();
  settings._setStorage(mem);
  mem.setItem('kki.settings', JSON.stringify({ models: { chat: 'x/y', image: '' } }));
  const s = settings.getSettings();
  eq(s.models.chat, 'x/y');
  eq(s.models.image, 'microsoft/mai-image-2.7-flash');
});

test('Einstellungen: Altersstufe folgt dem Alter', () => {
  settings._setStorage(memStorage());
  eq(settings.updateSettings({ profile: { age: 11 } }).profile.ageGroup, 'kind');
  eq(settings.updateSettings({ profile: { age: 12 } }).profile.ageGroup, 'teen');
  // Alter Widerspruch aus früheren Versionen: Altersstufe teen, Alter 10 -> kind
  const mem = memStorage();
  settings._setStorage(mem);
  mem.setItem('kki.settings', JSON.stringify({ profile: { name: 'A', ageGroup: 'teen', age: 10 } }));
  eq(settings.getSettings().profile.ageGroup, 'kind');
});

test('Einstellungen: Alter und Altersstufe folgen dem Geburtsdatum', () => {
  // Am Geburtstag zählt das neue Jahr, einen Tag vorher noch nicht.
  eq(settings.ageFromBirthDate('2016-03-15', new Date(2026, 2, 15)), 10);
  eq(settings.ageFromBirthDate('2016-03-15', new Date(2026, 2, 14)), 9);
  eq(settings.ageFromBirthDate('2016-02-29', new Date(2026, 1, 28)), 9);
  eq(settings.ageFromBirthDate('2016-02-29', new Date(2026, 2, 1)), 10);
  eq(settings.ageFromBirthDate('', new Date(2026, 0, 1)), null);
  eq(settings.ageFromBirthDate('2027-01-01', new Date(2026, 0, 1)), null);
  eq(settings.ageFromBirthDate('2016-02-30', new Date(2026, 0, 1)), null);

  settings._setStorage(memStorage());
  const birth = `${new Date().getFullYear() - 16}-01-01`;
  const s = settings.updateSettings({ profile: { name: 'Mia', age: 10, birthDate: birth } });
  eq(s.profile.age, 16);
  eq(s.profile.ageGroup, 'teen');
  // Ohne Geburtsdatum bleibt das zuletzt berechnete Alter als Rückfall.
  const s2 = settings.updateSettings({ profile: { birthDate: '' } });
  eq(s2.profile.age, 16);
  eq(s2.profile.ageGroup, 'teen');
});

test('English Chat: nur Englisch, Niveau nach Alter', () => {
  const mode = getMode('english');
  const sp = buildSystemPrompt({ getPrompt: (k) => DEFAULT_PROMPTS[k] || '', profile: { name: 'Lea', ageGroup: 'teen', age: 14 }, mode });
  assert(sp.includes('ausschließlich auf Englisch') && sp.includes('geht der Deutsch-Regel oben vor'), sp);
  assert(sp.includes('14 Jahren') || sp.includes('14 Jahre'), 'Alter eingesetzt');
});

test('Einstellungen: Schalter automatisch/manuell, manuelle Modelle bleiben', () => {
  const mem = memStorage();
  settings._setStorage(mem);
  // Alt: openrouter/auto im Chat-Feld -> manuell mit Standard-Modell
  mem.setItem('kki.settings', JSON.stringify({ models: { chat: 'openrouter/auto', vision: 'v/x' } }));
  let s = settings.getSettings();
  eq([s.autoModels, s.models.chat, s.models.vision], [false, 'openai/gpt-6-luna', 'v/x']);
  eq(settings.effectiveModel('chat'), 'openai/gpt-6-luna');
  settings.updateSettings({ autoModels: true });
  eq(settings.effectiveModel('chat'), 'openrouter/auto');
  eq(settings.effectiveModel('vision'), 'openrouter/auto');
  eq(settings.effectiveModel('image'), 'microsoft/mai-image-2.7-flash', 'Bilder immer manuell');
  eq(settings.getSettings().models.vision, 'v/x', 'manuelle Werte bleiben');
  settings.updateSettings({ autoModels: false });
  eq(settings.effectiveModel('vision'), 'v/x');
});

test('Prompts: eigene Version und Zurücksetzen', () => {
  settings._setStorage(memStorage());
  eq(settings.getPrompt('mode.chat'), DEFAULT_PROMPTS['mode.chat']);
  settings.setPrompt('mode.chat', 'Eigen');
  eq(settings.getPrompt('mode.chat'), 'Eigen');
  assert(settings.isPromptCustomized('mode.chat'));
  settings.resetPrompt('mode.chat');
  eq(settings.getPrompt('mode.chat'), DEFAULT_PROMPTS['mode.chat']);
});

test('PIN: setzen, prüfen, Sperre nach 5 Fehlversuchen', async () => {
  const st = memStorage();
  settings._setStorage(st);
  assert(!settings.isPinSet());
  let threw = false;
  try { await settings.setPin('12'); } catch { threw = true; }
  assert(threw, 'zu kurze PIN akzeptiert');
  await settings.setPin('4711');
  assert(settings.isPinSet());
  const raw = st.getItem('kki.pin');
  assert(!raw.includes('4711'), 'PIN im Klartext gespeichert');
  eq((await settings.verifyPin('4711')).ok, true);
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) eq((await settings.verifyPin('0000', t0)).ok, false);
  const fifth = await settings.verifyPin('0000', t0);
  assert(fifth.lockedMs > 0, 'keine Sperre');
  eq((await settings.verifyPin('4711', t0 + 1000)).ok, false, 'während Sperre');
  eq((await settings.verifyPin('4711', t0 + 61000)).ok, true, 'nach Sperre');
  settings.updateSettings({ apiKey: 'k', profile: { name: 'Mia' } });
  assert(settings.isConfigured());
  settings.clearSettings();
  assert(!settings.isPinSet());
});

// ---------------- Store ----------------

test('Store: Chat anlegen, Nachrichten, Reihenfolge, Titel', async () => {
  await store.clearAll();
  const c = await store.createChat({ modeId: 'chat' });
  const m1 = await store.addMessage(c.id, { role: 'user', parts: [{ type: 'text', text: 'Hallo' }] });
  await store.addMessage(c.id, { role: 'assistant', parts: [{ type: 'text', text: 'Hi' }] });
  const msgs = await store.getMessages(c.id);
  eq(msgs.map((m) => m.parts[0].text), ['Hallo', 'Hi']);
  const chat = await store.getChat(c.id);
  assert(chat.updatedAt >= m1.createdAt);
  eq(store.titleFromText('Warum ist der Himmel blau? Und das Meer?'), 'Warum ist der Himmel blau?');
  eq(store.titleFromText('Ein sehr sehr langer Satz ohne Punkt der einfach immer weiter geht'), 'Ein sehr sehr langer Satz ohne Punkt…');
});

test('Store: Anheften und Umbenennen ändern die Reihenfolge nicht, Angeheftete zuerst', async () => {
  await store.clearAll();
  const a = await store.createChat({ modeId: 'chat', title: 'A' });
  await new Promise((r) => setTimeout(r, 5));
  const b = await store.createChat({ modeId: 'chat', title: 'B' });
  eq((await store.listChats()).map((c) => c.title), ['B', 'A']);
  const before = (await store.getChat(a.id)).updatedAt;
  await store.updateChat(a.id, { pinned: true }, { touch: false });
  await store.updateChat(a.id, { title: 'Mein A', titleCustom: true }, { touch: false });
  eq((await store.getChat(a.id)).updatedAt, before, 'updatedAt unverändert');
  eq((await store.listChats()).map((c) => c.title), ['Mein A', 'B']);
  await store.addMessage(b.id, { role: 'user', parts: [{ type: 'text', text: 'neu' }] });
  eq((await store.listChats()).map((c) => c.title), ['Mein A', 'B'], 'Angeheftet bleibt oben');
  const exp = await store.exportAll();
  eq(exp.chats.find((c) => c.title === 'Mein A').pinned, true);
});

test('Ablauf: eigener Chat-Name wird nicht automatisch überschrieben', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Mia', ageGroup: 'kind', age: 10 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => sseResponse([chunk('Hi', { finish_reason: 'stop' }), 'data: [DONE]\n\n'])(url, init);
  try {
    const chat = await chatService.startChat('chat');
    const named = await store.updateChat(chat.id, { title: 'Mein Name', titleCustom: true }, { touch: false });
    await chatService.sendMessage({ chat: named, text: 'Erste Frage' }).done;
    eq((await store.getChat(chat.id)).title, 'Mein Name');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Store: Löschen entfernt Nachrichten und Bilder', async () => {
  await store.clearAll();
  const c = await store.createChat({ modeId: 'homework' });
  const blobId = await store.putBlob(new Blob(['x'], { type: 'image/jpeg' }));
  await store.addMessage(c.id, { role: 'user', parts: [{ type: 'image_in', blobId }] });
  assert(await store.getBlob(blobId));
  await store.deleteChat(c.id);
  eq((await store.getMessages(c.id)).length, 0);
  eq(await store.getBlob(blobId), null);
  eq((await store.listChats()).length, 0);
});

test('Store: hängende Streams werden repariert, Export enthält Bilder', async () => {
  await store.clearAll();
  const c = await store.createChat({ modeId: 'chat' });
  const blobId = await store.putBlob(new Blob(['abc'], { type: 'image/jpeg' }));
  await store.addMessage(c.id, { role: 'user', parts: [{ type: 'image_in', blobId }] });
  await store.addMessage(c.id, { role: 'assistant', parts: [{ type: 'text', text: 'hal' }], status: 'streaming' });
  eq(await store.repairInterrupted(), 1);
  const msgs = await store.getMessages(c.id);
  eq(msgs[1].status, 'aborted');
  const ex = await store.exportAll();
  eq(ex.chats.length, 1);
  assert(ex.chats[0].messages[0].parts[0].dataUrl.startsWith('data:image/jpeg;base64,'));
  await store.clearAll();
});

// ---------------- Ablauf (chat-service) ----------------

test('Ablauf: Nachricht senden, streamen, speichern, Titel setzen', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Mia', ageGroup: 'kind', age: 10 }, models: { vision: 'vision/model' } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  let sent = null;
  globalThis.fetch = (url, init) => {
    sent = JSON.parse(init.body);
    return sseResponse([chunk('Was hast du '), chunk('schon versucht?', { finish_reason: 'stop' }), 'data: [DONE]\n\n'])(url, init);
  };
  try {
    const chat = await chatService.startChat('homework');
    const events = [];
    const img = new Blob(['x'], { type: 'image/jpeg' });
    const run = chatService.sendMessage({ chat, text: 'Wie rechne ich 3/4 + 1/8? Bitte hilf mir.', images: [img], onUpdate: (e) => events.push(e.type) });
    const reply = await run.done;
    eq(reply.status, 'done');
    eq(reply.parts[0].text, 'Was hast du schon versucht?');
    eq(sent.model, 'vision/model', 'Foto -> Vision-Modell');
    eq(sent.messages[0].role, 'system');
    eq(sent.messages[1].content[1].type, 'image_url');
    assert(events[0] === 'user' && events[1] === 'start' && events.includes('delta') && events[events.length - 1] === 'end', events.join());
    const msgs = await store.getMessages(chat.id);
    eq(msgs.map((m) => m.role), ['user', 'assistant']);
    eq((await store.getChat(chat.id)).title, 'Wie rechne ich 3/4 + 1/8?');
    eq(chatService.noteFor(reply), '');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Ablauf: Budget erreicht -> Fehlernachricht, Diagnose ohne Key', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-geheim', profile: { name: 'Leo', ageGroup: 'teen', age: 14 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  globalThis.fetch = jsonResponse({ error: { code: 403, message: 'Budget limit exceeded (monthly limit).', metadata: { limit_source: 'openrouter_guardrail_budget' } } }, 403);
  try {
    const chat = await chatService.startChat('chat');
    const reply = await chatService.sendMessage({ chat, text: 'Hallo' }).done;
    eq(reply.status, 'error');
    eq(chatService.noteFor(reply), textsFor('teen').errors.budget);
    const diag = settings.getLastError();
    eq(diag.kind, 'budget');
    assert(!JSON.stringify(diag).includes('sk-geheim'), 'Key in Diagnose');
  } finally {
    globalThis.fetch = realFetch;
    await store.clearAll();
  }
});

// ---------------- Profiles, tiles, thinking levels (v2) ----------------

test('Migration: v1 -> v2 keeps data, tiles on defaults; fresh install stays empty', () => {
  eq(settings.migrate({}), {});
  eq(settings.migrate(null), {});
  const v1 = { apiKey: 'sk-x', profile: { name: 'Mia', age: 10 }, limits: { imagesPerDay: 2 } };
  const m = settings.migrate(v1);
  eq(m.settingsVersion, 2);
  eq(m.profile, { name: 'Mia', age: 10, type: 'auto' });
  eq(m.tiles.enabled, null);
  eq(m.tiles.order, MODES.map((x) => x.id));
  eq([m.apiKey, m.limits.imagesPerDay], ['sk-x', 2]);
  eq(settings.migrate(m), m, 'v2 unchanged');
  // Migrated kid still sees exactly the five old tiles.
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-x', profile: { name: 'Mia', age: 10 } });
  eq(tilesFor(settings.getSettings()).map((x) => x.id), ['homework', 'writing', 'chat', 'english', 'paint']);
});

test('Profil: Typ erwachsen setzt eigene Altersgruppe, kein Kinderschutz-Prompt', () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ profile: { name: 'Anna', age: 10, type: 'adult' } });
  const s = settings.getSettings();
  eq([s.profile.type, s.profile.ageGroup], ['adult', 'adult']);
  const sp = buildSystemPrompt({ getPrompt: (k) => DEFAULT_PROMPTS[k] || '', profile: s.profile, mode: getMode('assistant') });
  assert(!sp.includes('Kummer'), 'no child-safety hotline for adults');
  assert(sp.startsWith(DEFAULT_PROMPTS['base.adult'].trim().slice(0, 30)), 'base.adult first');
  const kid = buildSystemPrompt({ getPrompt: (k) => DEFAULT_PROMPTS[k] || '', profile: { name: 'Mia', ageGroup: 'kind', age: 10 }, mode: getMode('chat') });
  assert(kid.includes('Kummer'), 'kids keep the safety base');
  settings.updateSettings({ profile: { type: 'auto', age: 14 } });
  eq(settings.getSettings().profile.ageGroup, 'teen');
});

test('Kacheln: Standard je Gruppe, Reihenfolge, Malen weg bei 0 Bildern', () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ profile: { name: 'Lea', age: 14 } });
  eq(tilesFor(settings.getSettings()).map((m) => m.id), ['assistant', 'english', 'norsk']);
  settings.updateSettings({ profile: { type: 'adult' } });
  eq(tilesFor(settings.getSettings()).map((m) => m.id), ['assistant']);
  settings.updateSettings({ profile: { type: 'kind' } });
  eq(tilesFor(settings.getSettings()).map((m) => m.id), ['homework', 'writing', 'chat', 'english', 'paint']);
  settings.updateSettings({ tiles: { enabled: ['paint', 'norsk', 'chat'], order: ['norsk', 'paint', 'chat', 'homework', 'writing', 'english', 'assistant'] } });
  eq(tilesFor(settings.getSettings()).map((m) => m.id), ['norsk', 'paint', 'chat']);
  settings.updateSettings({ limits: { imagesPerDay: 0 } });
  eq(tilesFor(settings.getSettings()).map((m) => m.id), ['norsk', 'chat']);
});

test('Denkstufen: Modell und Effort je Stufe, Modellwahl, Auto unberührt', () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ profile: { type: 'adult' } });
  const s = settings.getSettings();
  const mode = getMode('assistant');
  eq(chatService.textModelFor({ settings: s, mode, hasImage: false }), { model: 'openai/gpt-6-luna', effort: 'none', fallback: true });
  eq(chatService.textModelFor({ settings: s, mode, hasImage: false, thinking: 'deep' }), { model: 'openai/gpt-6.2-sol', effort: 'medium', fallback: false });
  eq(chatService.textModelFor({ settings: s, mode, hasImage: true, thinking: 'expert' }), { model: 'google/gemini-4-neon', effort: 'high', fallback: false });
  eq(chatService.textModelFor({ settings: s, mode, hasImage: false, model: 'anthropic/claude-haiku-5.5' }), { model: 'anthropic/claude-haiku-5.5', effort: 'none', fallback: true });
  // Modes without thinking levels ignore them.
  eq(chatService.textModelFor({ settings: s, mode: getMode('chat'), hasImage: false, thinking: 'expert' }).model, 'openai/gpt-6-luna');
  settings.updateSettings({ autoModels: true });
  const a = settings.getSettings();
  eq(chatService.textModelFor({ settings: a, mode, hasImage: false }).model, 'openrouter/auto');
  eq(chatService.textModelFor({ settings: a, mode, hasImage: false, thinking: 'deep' }).model, 'openai/gpt-6.2-sol');
});

test('Denkstufen: Experte sendet high, kein Rückfall bei 400; Stufe im Chat gespeichert', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Lea', age: 14 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = (url, init) => {
    sent.push(JSON.parse(init.body));
    return jsonResponse({ error: { code: 400, message: 'bad' } }, 400)();
  };
  try {
    const chat = await chatService.startChat('assistant', { thinking: 'expert' });
    eq((await store.getChat(chat.id)).thinking, 'expert');
    const r = await chatService.sendMessage({ chat, text: 'Hallo' }).done;
    eq(r.status, 'error');
    eq(sent.length, 1, 'no retry');
    eq([sent[0].model, sent[0].reasoning.effort], ['google/gemini-4-neon', 'high']);
    const normal = await chatService.startChat('assistant', { thinking: 'normal' });
    eq((await store.getChat(normal.id)).thinking, undefined, 'normal is not stored');
  } finally {
    globalThis.fetch = realFetch;
    await store.clearAll();
  }
});

test('Assistent: Bild erstellen geht an die Bild-API, ohne Knopf an den Chat', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Lea', age: 14 } });
  await store.clearAll();
  const realFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = (url, init) => {
    urls.push(String(url));
    if (String(url).includes('/images')) return jsonResponse({ data: [{ b64_json: PNG_1PX, media_type: 'image/png' }] }, 200)();
    return sseResponse([chunk('Ok', { finish_reason: 'stop' }), 'data: [DONE]\n\n'])(url, init);
  };
  try {
    const chat = await chatService.startChat('assistant');
    const r1 = await chatService.sendMessage({ chat, text: 'Ein Leuchtturm', asImage: true }).done;
    eq(r1.parts[0].type, 'image_out');
    assert(urls[0].includes('/images'), urls[0]);
    eq(settings.imagesUsedToday(), 1);
    const r2 = await chatService.sendMessage({ chat, text: 'Male einen Leuchtturm' }).done;
    eq(r2.parts[0].type, 'text');
    assert(urls[1].includes('/chat/completions'), urls[1]);
  } finally {
    globalThis.fetch = realFetch;
    await store.clearAll();
  }
});

test('Sprachkacheln: Niveau B1 und keine Übersetzung als Standard, Kinder ohne', async () => {
  settings._setStorage(memStorage());
  settings.updateSettings({ apiKey: 'sk-test', profile: { name: 'Lea', age: 14 } });
  const norsk = getMode('norsk');
  const p = settings.getSettings().profile;
  eq(chatService.languageFor(norsk, p), { level: 'B1', translate: false });
  eq(chatService.languageFor(getMode('assistant'), p), null);
  eq(chatService.languageFor(norsk, { ageGroup: 'kind' }), null);
  settings.setPref('lang.no', { level: 'A2', translate: true });
  eq(chatService.languageFor(norsk, p), { level: 'A2', translate: true });
  settings.setPref('lang.no', null);
  await store.clearAll();
  const realFetch = globalThis.fetch;
  let body = null;
  globalThis.fetch = (url, init) => {
    body = JSON.parse(init.body);
    return sseResponse([chunk('Hei', { finish_reason: 'stop' }), 'data: [DONE]\n\n'])(url, init);
  };
  try {
    const chat = await chatService.startChat('norsk');
    await chatService.sendMessage({ chat, text: 'Hei' }).done;
    const sys = body.messages[0].content;
    assert(sys.includes('B1') && sys.includes(DEFAULT_PROMPTS['lang.translate.off']), sys);
    assert(!sys.includes('{level}'), 'placeholder filled');
  } finally {
    globalThis.fetch = realFetch;
    await store.clearAll();
  }
});

// ---------------- Bilder ----------------

test('Bilder: Größe, Validierung, Komprimierung', async () => {
  eq(fitSize(4000, 3000), { width: 1280, height: 960 });
  eq(fitSize(800, 600), { width: 800, height: 600 });
  eq(validateFile({ type: 'application/pdf', size: 1 }), 'notAnImage');
  eq(validateFile({ type: 'image/png', size: 1e9 }), 'tooBig');
  eq(validateFile({ type: 'image/png', size: 100 }), null);

  const cv = document.createElement('canvas');
  cv.width = 3000;
  cv.height = 1500;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#3a7';
  ctx.fillRect(0, 0, 3000, 1500);
  const png = await new Promise((r) => cv.toBlob(r, 'image/png'));
  const out = await compressImage(png);
  eq([out.width, out.height, out.blob.type], [1280, 640, 'image/jpeg']);

  let code = null;
  try { await compressImage(new Blob(['kein bild'], { type: 'image/png' })); } catch (e) { code = e.code; }
  eq(code, 'unreadable');
});

// ---------------- Jahreszeiten-Bild ----------------

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };

test('Jahreszeiten: Ostersonntag und 1. Advent', () => {
  eq([2026, 2027, 2028, 2019, 2038].map((y) => ymd(easterSunday(y))), ['2026-04-05', '2027-03-28', '2028-04-16', '2019-04-21', '2038-04-25']);
  eq([2026, 2027, 2028, 2022, 2023].map((y) => ymd(firstAdvent(y))), ['2026-11-29', '2027-11-28', '2028-12-03', '2022-11-27', '2023-12-03']);
});

test('Jahreszeiten: Monatsbild und Feiertags-Zeiträume', () => {
  const cases = {
    '2026-01-01': 'newyear', '2026-01-02': '01-january', '2026-12-31': 'newyear',
    '2026-02-11': '02-february', '2026-02-12': 'carneval', '2026-02-18': 'carneval', '2026-02-19': '02-february',
    '2026-03-21': '03-march', '2026-03-22': 'easter', '2026-04-12': 'easter', '2026-04-13': '04-april',
    '2027-03-14': 'easter', '2027-03-13': '03-march', '2027-04-04': 'easter', '2027-04-05': '04-april',
    '2026-05-15': '05-may', '2026-07-01': '07-july', '2026-10-24': '10-october', '2026-10-25': 'halloween', '2026-10-31': 'halloween',
    '2026-11-01': '11-november', '2026-11-07': '11-november', '2026-11-08': 'st-martin', '2026-11-12': 'st-martin', '2026-11-13': '11-november',
    '2026-11-28': '11-november', '2026-11-29': 'advent-1', '2026-12-05': 'advent-1', '2026-12-06': 'nikolaus', '2026-12-07': 'advent-2',
    '2026-12-12': 'advent-2', '2026-12-13': 'advent-3', '2026-12-19': 'advent-3', '2026-12-20': 'advent-4', '2026-12-23': 'advent-4',
    '2026-12-24': 'christmas', '2026-12-26': 'christmas', '2026-12-27': '12-december', '2026-12-30': '12-december',
    // 2028: 1st Advent on Dec 3, 4th Advent on Dec 24 -> advent-4 never shows (Christmas wins).
    '2028-11-30': '11-november', '2028-12-02': '12-december', '2028-12-03': 'advent-1', '2028-12-17': 'advent-3', '2028-12-23': 'advent-3', '2028-12-24': 'christmas',
    '2026-05-10': 'mothersday', '2026-05-09': '05-may', '2027-05-09': 'mothersday', '2026-05-17': 'syttende-mai', '2026-05-18': '05-may',
  };
  for (const [d, want] of Object.entries(cases)) eq(seasonFor(day(d)), want, d);
  // Uhrzeit spielt keine Rolle.
  eq(seasonFor(new Date(2026, 1, 12, 0, 0, 1)), 'carneval');
  eq(seasonFor(new Date(2026, 1, 18, 23, 59, 59)), 'carneval');
  eq(seasonImage(day('2026-06-10')), 'assets/seasons/light/06-june.webp');
  eq(seasonImage(day('2026-06-10'), { dark: true }), 'assets/seasons/dark/06-june.webp');
  eq(seasonImage(day('2026-12-24'), { dark: true, birthDate: '2012-12-24' }), 'assets/seasons/dark/christmas.webp');
});

test('Jahreszeiten: Muttertag und Geburtstag', () => {
  eq([2026, 2027, 2028, 2030].map(mothersDay), [10, 9, 14, 12]);
  const b = { birthDate: '2012-03-14' };
  eq(seasonFor(day('2026-03-14'), b), 'birthday');
  eq(seasonFor(day('2026-03-15'), b), '03-march');
  eq(seasonFor(day('2026-03-14')), '03-march');
  eq(seasonFor(day('2026-03-14'), { birthDate: '' }), '03-march');
  // Feb 29: on Feb 28 in non-leap years.
  eq(seasonFor(day('2027-02-28'), { birthDate: '2016-02-29' }), 'birthday');
  eq(seasonFor(day('2028-02-28'), { birthDate: '2016-02-29' }), 'carneval'); // leap year: no birthday on Feb 28
  eq(seasonFor(day('2028-02-29'), { birthDate: '2016-02-29' }), 'birthday');
  // Priority: birthday beats Advent and Nikolaus, loses to Christmas and New Year.
  eq(seasonFor(day('2026-12-06'), { birthDate: '2012-12-06' }), 'birthday');
  eq(seasonFor(day('2026-12-01'), { birthDate: '2012-12-01' }), 'birthday');
  eq(seasonFor(day('2026-12-24'), { birthDate: '2012-12-24' }), 'christmas');
  eq(seasonFor(day('2027-01-01'), { birthDate: '2012-01-01' }), 'newyear');
});

test('Jahreszeiten: Beschriftung für jedes Motiv', () => {
  const keys = new Set();
  for (let d = new Date(2026, 0, 1, 12); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
    keys.add(seasonFor(d));
  }
  keys.add('advent-4'); // Does not show in 2028 (4th Advent falls on Dec 24).
  keys.add('birthday');
  for (const k of keys) assert(seasonLabel(k).trim().length > 0, 'fehlt: ' + k);
  eq(seasonLabel('newyear'), 'Guten Rutsch und frohes neues Jahr!');
  eq(seasonLabel('advent-3'), '3. Advent');
  eq(seasonLabel('unknown'), '');
});

test('Jahreszeiten: jede Bilddatei existiert', async () => {
  const keys = [...new Set([
    '01-january', '02-february', '03-march', '04-april', '05-may', '06-june',
    '07-july', '08-august', '09-september', '10-october', '11-november', '12-december',
    ...Object.values(HOLIDAYS).flat(),
  ])];
  eq(keys.length, 26);
  for (const dir of ['light/', 'dark/']) {
    for (const k of keys) {
      const img = new Image();
      img.src = new URL('../assets/seasons/' + dir + k + '.webp', import.meta.url).href;
      await img.decode().catch(() => { throw new Error('fehlt oder defekt: ' + dir + k); });
      eq([img.naturalWidth, img.naturalHeight], [512, 512], dir + k);
    }
  }
});

test('Jahreszeiten: Bild standardmäßig an, abschaltbar', () => {
  settings._setStorage(memStorage());
  eq(isSeasonVisualOn(), true);
  settings.setPref('seasonVisual', false);
  eq(isSeasonVisualOn(), false);
  settings.setPref('seasonVisual', null);
  eq(isSeasonVisualOn(), true);
});

// ---------------- Runner ----------------

const list = document.getElementById('results');
let failed = 0;
for (const t of tests) {
  const li = document.createElement('li');
  try {
    await t.fn();
    li.className = 'pass';
    li.textContent = '✓ ' + t.name;
  } catch (e) {
    failed++;
    li.className = 'fail';
    li.textContent = '✗ ' + t.name + '\n' + (e && e.stack ? e.stack : e);
  }
  list.appendChild(li);
}
const summary = `${tests.length - failed}/${tests.length} bestanden`;
document.getElementById('summary').textContent = summary;
document.title = (failed ? 'FAIL ' : 'PASS ') + summary;

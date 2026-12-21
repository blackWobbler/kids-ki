// End-to-End-Test der Oberfläche in headless Chrome mit simulierter OpenRouter-API.
// Voraussetzung: lokaler Server, z. B. `python3 -m http.server 8765`
// Aufruf: node tests/e2e.mjs [baseUrl] [--shots=ordner]

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:8765/';
const shotsArg = process.argv.find((a) => a.startsWith('--shots='));
const shotsDir = shotsArg ? shotsArg.slice(8) : null;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9334;
const profile = mkdtempSync(join(tmpdir(), 'kki-e2e-'));
const proc = spawn(chrome, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--window-size=1440,900',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Simulierte API im Browser: ersetzt fetch für openrouter.ai.
const MOCK = `(() => {
  const realFetch = window.fetch.bind(window);
  window.__mock = { mode: 'ok', requests: [] };
  const enc = new TextEncoder();
  const sse = (parts, delay) => new ReadableStream({
    async start(c) {
      for (const p of parts) { await new Promise(r => setTimeout(r, delay)); c.enqueue(enc.encode(p)); }
      c.close();
    }
  });
  const chunk = (t, fin) => 'data: ' + JSON.stringify({ model: 'mock/model', choices: [{ delta: { content: t }, finish_reason: fin || null }] }) + '\\n\\n';
  window.fetch = async (url, init) => {
    if (!String(url).startsWith('https://openrouter.ai/')) return realFetch(url, init);
    window.__mock.requests.push({ url: String(url), headers: init && init.headers, body: init && init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/key')) {
      return new Response(JSON.stringify({ data: { label: 'x', limit: 5, limit_remaining: 4.2, limit_reset: 'monthly', usage_monthly: 0.8, effective_budget: { limit_usd: 5, remaining_usd: 4.2, reset_interval: 'monthly', resets_at: '2027-01-01T00:00:00.000Z' } } }), { status: 200 });
    }
    if (String(url).endsWith('/images')) {
      await new Promise(r => setTimeout(r, 400));
      return new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', media_type: 'image/png' }], usage: { cost: 0.04 } }), { status: 200 });
    }
    if (window.__mock.mode === 'budget') {
      return new Response(JSON.stringify({ error: { code: 403, message: 'Budget limit exceeded (monthly limit).', metadata: { limit_source: 'openrouter_guardrail_budget' } } }), { status: 403 });
    }
    const slow = window.__mock.mode === 'slow';
    const words = 'Gute Frage! **Was hast du schon versucht?**\\n\\n- Tipp 1: Gleicher Nenner\\n- Tipp 2: Erweitern'.split(/(?<= )/);
    const parts = [': OPENROUTER PROCESSING\\n\\n', ...words.map(w => chunk(w)), chunk('', 'stop'), 'data: [DONE]\\n\\n'];
    const body = sse(parts, slow ? 250 : 15);
    if (init && init.signal) init.signal.addEventListener('abort', () => {});
    return { ok: true, status: 200, body: init && init.signal ? abortable(body, init.signal) : body };
  };
  function abortable(stream, signal) {
    const reader = stream.getReader();
    return new ReadableStream({
      async pull(c) {
        if (signal.aborted) return c.error(new DOMException('Aborted', 'AbortError'));
        const p = new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')), { once: true }));
        try {
          const { value, done } = await Promise.race([reader.read(), p]);
          if (done) c.close(); else c.enqueue(value);
        } catch (e) { c.error(e); }
      }
    });
  }
})();`;

async function cdpTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* warten */ }
    await sleep(200);
  }
  throw new Error('Chrome nicht erreichbar');
}

const results = [];
let failed = 0;
async function step(name, fn) {
  try {
    await fn();
    results.push('✓ ' + name);
  } catch (e) {
    failed++;
    results.push('✗ ' + name + '\n   ' + (e && e.message));
  }
}

let exitCode = 1;
try {
  const ws = new WebSocket(await cdpTarget());
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'Fehler im Browser');
    return r.result.result.value;
  };
  const waitFor = async (expr, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await evaluate(`return Boolean(${expr})`)) return;
      await sleep(100);
    }
    throw new Error('Zeitüberschreitung: ' + expr);
  };
  const shot = async (name) => {
    if (!shotsDir) return;
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotsDir, name + '.png'), Buffer.from(r.result.data, 'base64'));
  };
  const load = async () => {
    await send('Page.navigate', { url: base });
    await waitFor('document.readyState === "complete" && document.querySelector("#chat .welcome")');
  };
  const type = (sel, value) => evaluate(`const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
  const click = (sel) => evaluate(`const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('fehlt: ${sel.replace(/'/g, '')}'); el.click(); return true;`);
  const text = (sel) => evaluate(`const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent : null;`);

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK });

  await step('Erststart zeigt Eltern-Hinweis, keine Eingabe', async () => {
    await load();
    await shot('01-erststart');
    const t = await text('#chat .notice');
    if (!t || !t.includes('Zahnrad')) throw new Error('Hinweis fehlt: ' + t);
    if (!(await evaluate('return document.getElementById("composer").hidden'))) throw new Error('Eingabe sichtbar');
  });

  await step('Eltern-Bereich: PIN festlegen', async () => {
    await click('#open-parents');
    await waitFor('document.getElementById("parents-dialog").open && document.getElementById("pin-new")');
    await type('#pin-new', '4711');
    await type('#pin-new2', '4712');
    await click('#parents-body button[type=submit]');
    const msg = await text('#parents-body .form-msg');
    if (!msg.includes('stimmen nicht')) throw new Error('keine Prüfung: ' + msg);
    await type('#pin-new2', '4711');
    await click('#parents-body button[type=submit]');
    await waitFor('document.getElementById("set-name")');
  });

  await step('Einstellungen speichern, Verbindung testen', async () => {
    const saveDisabled = () => evaluate('return document.querySelector("#parents-body .settings button[type=submit]").disabled');
    if (!(await saveDisabled())) throw new Error('Speichern aktiv ohne Änderung');
    const note = await text('#privacy-note');
    if (!note.includes('keinen eigenen Server') || !note.includes('Das Geburtsdatum')) throw new Error('Datenschutz-Hinweis: ' + note);
    const nameLabel = await text('label[for=set-name]');
    if (nameLabel !== 'Name oder Spitzname') throw new Error('Label: ' + nameLabel);
    // Schließen-Knopf bleibt beim Scrollen sichtbar
    await evaluate('const d = document.getElementById("parents-dialog"); d.scrollTop = d.scrollHeight; return true;');
    await sleep(100);
    const vis = await evaluate('const d = document.getElementById("parents-dialog").getBoundingClientRect(); const b = document.getElementById("parents-close").getBoundingClientRect(); return b.top >= d.top && b.bottom <= d.bottom && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest("#parents-close") !== null;');
    if (!vis) throw new Error('Schließen-Knopf nach Scrollen nicht sichtbar');
    await evaluate('document.getElementById("parents-dialog").scrollTop = 0; return true;');
    await click('#set-auto');
    if (!(await evaluate('return document.getElementById("set-mchat").disabled && !document.getElementById("set-mimage").disabled'))) throw new Error('Schalter sperrt Felder nicht richtig');
    if (await saveDisabled()) throw new Error('Schalter zählt nicht als Änderung');
    await evaluate('document.getElementById("set-auto").scrollIntoView({ block: "center" }); return true;');
    await shot('02b-modelle');
    await click('#set-auto');
    await evaluate('document.getElementById("parents-dialog").scrollTop = 0; return true;');
    await type('#set-name', 'Mia');
    if (await saveDisabled()) throw new Error('Speichern nach Änderung nicht aktiv');
    await type('#set-name', '');
    if (!(await saveDisabled())) throw new Error('Speichern aktiv, obwohl Änderung zurückgenommen');
    await type('#set-name', 'Mia');
    await type('#set-key', 'sk-or-v1-test');
    await click('#parents-body .settings .row .btn-ghost');
    await waitFor('document.querySelector("#parents-body .settings fieldset:nth-of-type(2) .form-msg").textContent.includes("noch übrig")');
    await shot('02-eltern');
    await click('#parents-body .settings button[type=submit]');
    const st = await text('.sticky-actions .form-msg');
    if (!st.includes('Gespeichert')) throw new Error(st);
    if (!(await saveDisabled())) throw new Error('Speichern nach dem Speichern noch aktiv');
    await click('#parents-close');
    await waitFor('!document.getElementById("parents-dialog").open && document.querySelector(".mode-card")');
    if ((await text('.welcome-title')) !== 'Hallo Mia!') throw new Error('Begrüßung');
    if ((await text('#mode-label')) !== 'Kinder-KI' || (await evaluate('return document.title')) !== 'Kinder-KI') throw new Error('Titel für Kind');
    await waitFor('!document.getElementById("budget").hidden');
    const b = await text('#budget');
    if (!b.includes('4,20') || !b.includes('5,00')) throw new Error('Guthaben-Anzeige: ' + b);
    await shot('03-start');
  });

  await step('Eltern-Bereich ist nach Schließen wieder gesperrt', async () => {
    await click('#open-parents');
    await waitFor('document.getElementById("pin-check")');
    await sleep(150);
    const focused = await evaluate('return document.activeElement && document.activeElement.id');
    if (focused !== 'pin-check') throw new Error('PIN-Feld nicht fokussiert, sondern: ' + focused);
    if (await evaluate('return Boolean(document.getElementById("set-key"))')) throw new Error('Key sichtbar ohne PIN');
    await type('#pin-check', '0000');
    await click('#parents-body button[type=submit]');
    await waitFor('document.querySelector("#parents-body .form-msg").textContent.includes("Falsche PIN")');
    await click('#parents-close');
  });

  await step('Hausaufgaben: senden, streamen, Markdown', async () => {
    await click('.mode-card[data-mode="homework"]');
    await waitFor('!document.getElementById("composer").hidden');
    if (await evaluate('return document.getElementById("photo-btn").hidden')) throw new Error('Foto-Button fehlt');
    await type('#composer-input', 'Wie rechne ich 3/4 + 1/8?');
    await evaluate(`document.getElementById('composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true;`);
    await waitFor('document.querySelector(".msg-user")');
    await waitFor('document.querySelector(".msg-assistant .md strong")', 8000);
    await waitFor('!document.querySelector(".msg-assistant.is-streaming")', 8000);
    const html = await evaluate('return document.querySelector(".msg-assistant .md").innerHTML');
    if (!html.includes('<li>Tipp 1: Gleicher Nenner</li>')) throw new Error(html);
    if (!(await evaluate('return Boolean(document.querySelector(".msg-assistant .copy-btn"))'))) throw new Error('Kopieren fehlt');
    const req = await evaluate('return window.__mock.requests.filter(r => r.url.endsWith("/chat/completions")).pop()');
    if (req.body.messages[0].role !== 'system' || !req.body.messages[0].content.includes('Mia')) throw new Error('System-Prompt');
    if (req.headers['X-OpenRouter-App-Visibility'] !== 'hidden') throw new Error('Header');
    const title = await text('.chat-item.is-active .chat-item-title');
    if (title !== 'Wie rechne ich 3/4 + 1/8?') throw new Error('Titel: ' + title);
    await shot('04-chat');
  });

  await step('Stopp bricht die Antwort ab', async () => {
    await evaluate('window.__mock.mode = "slow"; return true;');
    await type('#composer-input', 'Noch eine Frage');
    await click('#send-btn');
    await waitFor('document.querySelectorAll(".msg-assistant .md").length === 2 && document.querySelectorAll(".msg-assistant .md")[1].textContent.length > 0', 8000);
    if (!(await evaluate('return document.getElementById("send-btn").classList.contains("is-stop")'))) throw new Error('kein Stopp-Button');
    await click('#send-btn');
    await waitFor('document.querySelectorAll(".msg-note").length && [...document.querySelectorAll(".msg-note")].some(n => n.textContent.includes("abgebrochen"))', 5000);
    await waitFor('!document.getElementById("send-btn").classList.contains("is-stop")', 2000);
  });

  await step('Budget erreicht: kindgerechte Meldung', async () => {
    await evaluate('window.__mock.mode = "budget"; return true;');
    await type('#composer-input', 'Hallo?');
    await click('#send-btn');
    await waitFor('document.querySelector(".msg.is-error .msg-note")', 5000);
    const n = await text('.msg.is-error .msg-note');
    if (!n.includes('Guthaben')) throw new Error(n);
    await shot('05-fehler');
    await evaluate('window.__mock.mode = "ok"; return true;');
  });

  await step('Nach Neuladen: Chat und Nachrichten noch da', async () => {
    await load();
    await waitFor('document.querySelectorAll(".chat-item").length === 1');
    await click('.chat-item-open');
    await waitFor('document.querySelectorAll(".msg").length === 6');
  });

  await step('Schreiben-Modus: kein Foto-Button', async () => {
    await click('#new-chat');
    await waitFor('document.querySelector(".mode-card")');
    await click('.mode-card[data-mode="writing"]');
    if (!(await evaluate('return document.getElementById("photo-btn").hidden'))) throw new Error('Foto-Button sichtbar');
  });

  const titles = () => evaluate('return [...document.querySelectorAll(".chat-item-title")].map(e => e.textContent)');
  const menuOf = async (title, label, shotName) => {
    await evaluate(`const li = [...document.querySelectorAll('.chat-item')].find(li => li.querySelector('.chat-item-title').textContent === ${JSON.stringify(title)}); li.querySelector('.chat-item-menu').click(); return true;`);
    await waitFor('document.getElementById("chat-menu").matches(":popover-open")');
    if (shotName) await shot(shotName);
    await evaluate(`[...document.querySelectorAll('#chat-menu [role=menuitem]')].find(b => b.textContent === ${JSON.stringify(label)}).click(); return true;`);
  };

  await step('Chat anheften: bleibt oben, auch wenn ein anderer neuer ist', async () => {
    await type('#composer-input', 'Erzähl von einem Drachen');
    await click('#send-btn');
    await waitFor('document.querySelectorAll(".chat-item").length === 2');
    await waitFor('!document.querySelector(".msg-assistant.is-streaming")', 8000);
    const before = await titles();
    if (before[0] !== 'Erzähl von einem Drachen') throw new Error('Reihenfolge vorher: ' + before);
    await menuOf('Wie rechne ich 3/4 + 1/8?', 'Anheften');
    await waitFor('document.querySelector(".chat-group-title") && document.querySelector(".chat-group-title").textContent === "Angeheftet"');
    const after = await titles();
    if (after[0] !== 'Wie rechne ich 3/4 + 1/8?') throw new Error('Reihenfolge nachher: ' + after);
    if (!(await evaluate('return Boolean(document.querySelector(".chat-item.is-pinned .chat-item-pin"))'))) throw new Error('Pin-Symbol fehlt');
    if (!(await evaluate('return document.activeElement && document.activeElement.classList.contains("chat-item-menu")'))) throw new Error('Fokus nach Anheften verloren');
  });

  await step('Chat umbenennen, Name bleibt nach Neuladen', async () => {
    await menuOf('Wie rechne ich 3/4 + 1/8?', 'Umbenennen');
    await waitFor('document.getElementById("text-dialog").open').catch(async (e) => { throw new Error('1. Umbenennen: ' + e.message + ' | menu open=' + (await evaluate('return document.getElementById("chat-menu").matches(":popover-open")'))); });
    if ((await evaluate('return document.getElementById("text-input").value')) !== 'Wie rechne ich 3/4 + 1/8?') throw new Error('Vorbelegung');
    await type('#text-input', '  Bruchrechnen  ');
    await click('#text-ok');
    await waitFor('!document.getElementById("text-dialog").open');
    await waitFor('document.querySelector(".chat-item-title").textContent === "Bruchrechnen"');
    // Abbrechen ändert nichts
    await menuOf('Bruchrechnen', 'Umbenennen');
    await waitFor('document.getElementById("text-dialog").open').catch(async (e) => { throw new Error('2. Umbenennen: ' + e.message + ' | menu open=' + (await evaluate('return document.getElementById("chat-menu").matches(":popover-open")'))); });
    await type('#text-input', 'Quatsch');
    await click('#text-cancel');
    await load();
    await waitFor('document.querySelectorAll(".chat-item").length === 2');
    const t = await titles();
    if (t[0] !== 'Bruchrechnen' || t[1] !== 'Erzähl von einem Drachen') throw new Error('nach Neuladen: ' + t);
    await shot('06-angeheftet');
  });

  await step('Chat lösen und löschen über das Menü', async () => {
    await menuOf('Bruchrechnen', 'Nicht mehr anheften', '07-menue');
    await waitFor('!document.querySelector(".chat-group-title")');
    const listText = await text('#chat-list');
    if (listText.includes('null')) throw new Error('Liste zeigt „null“: ' + listText);
    await menuOf('Bruchrechnen', 'Löschen');
    await waitFor('document.getElementById("confirm-dialog").open');
    await click('#confirm-ok');
    await waitFor('document.querySelectorAll(".chat-item").length === 1');
    if ((await titles())[0] !== 'Erzähl von einem Drachen') throw new Error('falscher Chat gelöscht');
  });

  await step('Malen: Hinweis auf Kosten, Bild erscheint, speichern, Zähler', async () => {
    await click('#new-chat');
    await waitFor('document.querySelector(".mode-card[data-mode=paint]")');
    await click('.mode-card[data-mode="paint"]');
    await waitFor('!document.getElementById("composer").hidden');
    const intro = await text('.chat-intro');
    if (!intro.includes('40 Fragen') || !intro.includes('noch 10 Bilder')) throw new Error('Einleitung: ' + intro);
    if ((await evaluate('return document.getElementById("composer-input").placeholder')) !== 'Was soll ich malen?') throw new Error('Platzhalter');
    if (await evaluate('return document.getElementById("photo-btn").hidden')) throw new Error('Vorlage-Foto nicht möglich');
    await type('#composer-input', 'Ein Drache im Schnee');
    await click('#send-btn');
    await waitFor('document.querySelector(".painting")', 3000);
    await waitFor('document.querySelector(".msg-image-out") && document.querySelector(".msg-image-out").naturalWidth === 1', 6000);
    if (!(await evaluate('return Boolean(document.querySelector(".save-btn"))'))) throw new Error('Speichern-Knopf fehlt');
    await waitFor('document.querySelector(".chat-intro-left").textContent.includes("noch 9 Bilder")');
    const req = await evaluate('return window.__mock.requests.filter(r => r.url.endsWith("/images")).pop()');
    if (!req.body.prompt.includes('Ein Drache im Schnee')) throw new Error('Prompt');
    if (req.body.input_references) throw new Error('erstes Bild mit Vorlage');
    await shot('08-malen');
  });

  await step('Malen: neuer Wunsch ohne Vorlage, „Dieses Bild ändern“ mit Vorlage', async () => {
    const imgReqs = () => evaluate('return window.__mock.requests.filter(r => r.url.endsWith("/images"))');
    await type('#composer-input', 'Eine Geisterburg');
    await click('#send-btn');
    await waitFor('document.querySelectorAll(".msg-image-out").length === 2', 6000);
    let reqs = await imgReqs();
    if (reqs[reqs.length - 1].body.input_references) throw new Error('neuer Wunsch hat alte Vorlage bekommen');
    await waitFor('!document.getElementById("send-btn").classList.contains("is-stop")', 3000);
    await click('.edit-btn');
    await waitFor('document.querySelector(".preview-edit img") && document.querySelector(".preview-edit img").src.startsWith("blob:")');
    if ((await evaluate('return document.getElementById("composer-input").placeholder')) !== 'Was soll ich an dem Bild ändern?') throw new Error('Platzhalter Ändern');
    await shot('09-aendern');
    await type('#composer-input', 'Mach ihn rosa');
    await click('#send-btn');
    await waitFor('document.querySelectorAll(".msg-image-out").length === 3', 6000);
    reqs = await imgReqs();
    const last = reqs[reqs.length - 1].body;
    if (!last.input_references || last.input_references.length !== 1) throw new Error('keine Vorlage beim Ändern');
    if (await evaluate('return Boolean(document.querySelector(".preview-edit"))')) throw new Error('Änderungs-Chip bleibt stehen');
    if (!(await evaluate('return Boolean(document.querySelector(".msg-user .msg-ref img"))'))) throw new Error('Vorschau im Verlauf fehlt');
  });

  await step('English Chat: Karte, Platzhalter', async () => {
    await click('#new-chat');
    await waitFor('document.querySelector(".mode-card[data-mode=english]")');
    if ((await evaluate('return document.querySelectorAll(".mode-card").length')) !== 5) throw new Error('nicht 5 Kacheln');
    await shot('10-start-5');
    await click('.mode-card[data-mode="english"]');
    if ((await evaluate('return document.getElementById("composer-input").placeholder')) !== 'Write in English…') throw new Error('Platzhalter');
  });

  await step('Jahreszeiten-Bild: Seitenleiste, auch im Chat, abschaltbar, bei niedrigem Fenster aus, keine Überlappung', async () => {
    const vis = () => evaluate(`const el = document.getElementById('season-side'); return !el.hidden && getComputedStyle(el).display !== 'none' && getComputedStyle(el).backgroundImage.includes('assets/seasons/') && el.getBoundingClientRect().height > 50;`);
    await click('#new-chat');
    await waitFor('document.querySelector("#chat .welcome")');
    if (!(await vis())) throw new Error('Bild fehlt auf Startseite');
    const ok = await evaluate(`const u = getComputedStyle(document.getElementById('season-side')).backgroundImage.match(/url\\("?(.*?)"?\\)/)[1]; const img = new Image(); img.src = u; try { await img.decode(); } catch { return false; } return u.endsWith('.webp') && img.naturalWidth === 1600 && img.naturalHeight === 900;`);
    if (!ok) throw new Error('Bilddatei nicht ladbar');
    await shot('10a-season-kind');
    await click('.mode-card[data-mode="chat"]');
    if (!(await vis())) throw new Error('Bild fehlt im Chat');
    await click('#new-chat');
    await click('#season-toggle');
    if (!(await evaluate('return document.getElementById("season-side").hidden'))) throw new Error('Ausblenden wirkt nicht');
    await load();
    if (!(await evaluate('return document.getElementById("season-side").hidden'))) throw new Error('Wahl nicht gespeichert');
    if ((await text('#season-toggle')) !== 'Jahreszeiten-Bild zeigen') throw new Error('Knopftext');
    await click('#season-toggle');
    if (!(await vis())) throw new Error('Einblenden wirkt nicht');
    const pref = await evaluate('return JSON.parse(localStorage.getItem("kki.prefs") || "{}").seasonVisual ?? null');
    if (pref !== null) throw new Error('Standard sollte keinen Wert speichern: ' + pref);
    // Low window: picture and toggle are hidden by CSS.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 600, deviceScaleFactor: 1, mobile: false });
    try {
      await waitFor('getComputedStyle(document.getElementById("season-side")).display === "none" && getComputedStyle(document.getElementById("season-toggle")).display === "none"');
      await shot('10b-season-low');
    } finally {
      await send('Emulation.clearDeviceMetricsOverride');
    }
    await waitFor('getComputedStyle(document.getElementById("season-side")).display !== "none"');
    // Many chats: the list scrolls and never overlaps the picture.
    const ids = await evaluate(`const s = await import('/js/store.js'); const ids = []; for (let i = 1; i <= 30; i++) ids.push((await s.createChat({ modeId: 'chat', title: 'Test ' + i })).id); return ids;`);
    try {
      await load();
      await waitFor('document.querySelectorAll(".chat-item").length >= 30');
      const geo = await evaluate(`const w = document.querySelector('.chat-list-wrap'); const s = document.getElementById('season-side'); return { wrapBottom: w.getBoundingClientRect().bottom, sideTop: s.getBoundingClientRect().top, scrolls: w.scrollHeight > w.clientHeight, sideH: s.getBoundingClientRect().height };`);
      if (geo.wrapBottom > geo.sideTop + 0.5) throw new Error('Überlappung: ' + JSON.stringify(geo));
      if (!geo.scrolls) throw new Error('Liste scrollt nicht: ' + JSON.stringify(geo));
      if (geo.sideH < 50) throw new Error('Bild zusammengedrückt: ' + JSON.stringify(geo));
      await shot('10c-season-30-chats');
    } finally {
      await evaluate(`const s = await import('/js/store.js'); for (const id of ${JSON.stringify(ids)}) await s.deleteChat(id); return true;`);
      await load();
    }
  });

  await step('Titel und Design folgen der Altersstufe (16 Jahre -> AI Assistant, modern)', async () => {
    const now = new Date();
    const y = now.getFullYear() - 16;
    const m = now.getMonth() + 1;
    let d = now.getDate();
    if (m === 2 && d === 29 && !((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0)) d = 28;
    const birth = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    await click('#new-chat');
    await click('#open-parents');
    await waitFor('document.getElementById("pin-check")');
    await type('#pin-check', '4711');
    await click('#parents-body button[type=submit]');
    await waitFor('document.getElementById("set-birth")');
    await type('#set-birth', birth);
    const hint = await text('#set-birth + .hint-text');
    if (!hint.includes('16 Jahre') || !hint.includes('Jugendlich')) throw new Error('Hinweis: ' + hint);
    await click('#parents-body .settings button[type=submit]');
    await waitFor('document.querySelector(".sticky-actions .form-msg").textContent.includes("Gespeichert")');
    await click('#parents-close');
    await waitFor('!document.getElementById("parents-dialog").open');
    await waitFor('document.getElementById("mode-label").textContent === "AI Assistant" && document.title === "AI Assistant"');
    await load();
    if ((await text('#mode-label')) !== 'AI Assistant') throw new Error('Titel nach Neuladen: ' + (await text('#mode-label')));
    if ((await evaluate('return document.documentElement.dataset.theme')) !== 'modern') throw new Error('kein modernes Design');
    const cards = await evaluate('return [...document.querySelectorAll(".mode-card")].map(c => c.dataset.mode).join()');
    if (cards !== 'assistant,english,norsk') throw new Error('Kacheln: ' + cards);
    if (await evaluate('return document.getElementById("theme-toggle").hidden')) throw new Error('Design-Schalter fehlt');
    await shot('11-teen-start');
  });

  await step('Design-Schalter: hell/dunkel umschalten, bleibt nach Neuladen', async () => {
    const scheme = () => evaluate('return document.documentElement.dataset.colorScheme');
    const before = await scheme();
    if (before !== 'light' && before !== 'dark') throw new Error('kein Farbschema: ' + before);
    await click('#theme-toggle');
    const after = await scheme();
    if (after === before) throw new Error('Schalter ohne Wirkung');
    await load();
    if ((await scheme()) !== after) throw new Error('Wahl nicht gespeichert');
    await shot('12-teen-' + after);
    // The sidebar picture follows the colour scheme: night variants in dark mode.
    const seasonUrl = () => evaluate(`return getComputedStyle(document.getElementById('season-side')).backgroundImage.match(/url\\\"?(.*?)\\\"?\\)/)?.[1] || ''`);
    if (after === 'dark') {
      const u = await seasonUrl();
      if (!u.includes('/assets/seasons/dark/')) throw new Error('kein dunkles Bild: ' + u);
      const dec = await evaluate(`const u = getComputedStyle(document.getElementById('season-side')).backgroundImage.match(/url\\"?(.*?)\\"?\\)/)[1]; const img = new Image(); img.src = u; try { await img.decode(); } catch { return false; } return img.naturalWidth === 1600 && img.naturalHeight === 900;`);
      if (!dec) throw new Error('dunkles Bild nicht ladbar');
    } else if ((await seasonUrl()).includes('/dark/')) throw new Error('helles Design zeigt dunkles Bild');
    await click('#theme-toggle');
    if ((await scheme()) !== before) throw new Error('zurück geht nicht');
    if (before === 'dark') {
      if (!(await seasonUrl()).includes('/assets/seasons/dark/')) throw new Error('Schalter zurück: kein dunkles Bild');
    } else if ((await seasonUrl()).includes('/dark/')) throw new Error('Schalter zurück: noch dunkles Bild');
    const pref = await evaluate('return JSON.parse(localStorage.getItem("kki.prefs") || "{}").colorScheme ?? null');
    if (pref !== null) throw new Error('Systemwahl sollte keinen Wert speichern: ' + pref);
  });

  await step('Assistent: Denkstufen, Bild erstellen, Gründlich nutzt Sol', async () => {
    await click('.mode-card[data-mode="assistant"]');
    await waitFor('!document.getElementById("composer").hidden && !document.getElementById("composer-controls").hidden');
    const seg = await evaluate('return [...document.querySelectorAll(".segmented-btn")].map(b => b.dataset.value + ":" + b.getAttribute("aria-pressed")).join()');
    if (seg !== 'normal:true,deep:false,expert:false') throw new Error('Denkstufen: ' + seg);
    if (!(await evaluate('return Boolean(document.getElementById("image-toggle"))'))) throw new Error('Bild-Knopf fehlt');
    if (await evaluate('return Boolean(document.getElementById("model-select"))')) throw new Error('Modellwahl nur für Erwachsene');
    await click('.segmented-btn[data-value="deep"]');
    await type('#composer-input', 'Erklär mir Photosynthese');
    await click('#send-btn');
    await waitFor('!document.getElementById("send-btn").classList.contains("is-stop") && document.querySelector(".msg-assistant")', 6000);
    const req = await evaluate('return window.__mock.requests.filter(r => r.url.endsWith("/chat/completions")).pop().body');
    if (req.model !== 'openai/gpt-6.2-sol' || req.reasoning.effort !== 'medium') throw new Error('Anfrage: ' + req.model + ' ' + JSON.stringify(req.reasoning));
    await shot('13-assistent');
    await click('#image-toggle');
    if ((await evaluate('return document.getElementById("image-toggle").getAttribute("aria-pressed")')) !== 'true') throw new Error('Bild-Knopf nicht aktiv');
    await type('#composer-input', 'Ein Leuchtturm im Sturm');
    await click('#send-btn');
    await waitFor('document.querySelector(".msg-image-out") && document.querySelector(".msg-image-out").naturalWidth === 1', 6000);
    if ((await evaluate('return document.getElementById("image-toggle").getAttribute("aria-pressed")')) !== 'false') throw new Error('Bild-Knopf bleibt an');
    // New chat starts on Normal again.
    await click('#new-chat');
    await click('.mode-card[data-mode="assistant"]');
    await waitFor('document.querySelector(".segmented-btn[data-value=normal]") && document.querySelector(".segmented-btn[data-value=normal]").getAttribute("aria-pressed") === "true"');
  });

  await step('Norsk: Niveau und Übersetzung wählbar, gehen in den Prompt', async () => {
    await click('#new-chat');
    await click('.mode-card[data-mode="norsk"]');
    await waitFor('document.getElementById("level-select")');
    if ((await evaluate('return document.getElementById("level-select").value')) !== 'B1') throw new Error('Standard nicht B1');
    if ((await evaluate('return document.getElementById("translate-toggle").getAttribute("aria-pressed")')) !== 'false') throw new Error('Übersetzung an');
    if (await evaluate('return Boolean(document.querySelector(".segmented"))')) throw new Error('Denkstufen in Norsk');
    await evaluate('const s = document.getElementById("level-select"); s.value = "A2"; s.dispatchEvent(new Event("change")); return true;');
    await click('#translate-toggle');
    await type('#composer-input', 'Hei!');
    await click('#send-btn');
    await waitFor('!document.getElementById("send-btn").classList.contains("is-stop") && document.querySelector(".msg-assistant")', 6000);
    const sys = await evaluate('return window.__mock.requests.filter(r => r.url.endsWith("/chat/completions")).pop().body.messages[0].content');
    if (!sys.includes('A2') || !sys.includes('Deutsche Übersetzung: eingeschaltet')) throw new Error('Prompt: ' + sys.slice(-400));
    await shot('14-norsk');
  });

  await step('Erwachsen: nur Assistent -> öffnet direkt, Modellwahl', async () => {
    await click('#open-parents');
    await waitFor('document.getElementById("pin-check")');
    await type('#pin-check', '4711');
    await click('#parents-body button[type=submit]');
    await waitFor('document.getElementById("set-type")');
    await evaluate('const s = document.getElementById("set-type"); s.value = "adult"; s.dispatchEvent(new Event("change", { bubbles: true })); return true;');
    const ticked = await evaluate('return [...document.querySelectorAll("#tile-list input:checked")].map(i => i.id).join()');
    if (ticked !== 'tile-assistant') throw new Error('Standard-Kacheln Erwachsen: ' + ticked);
    await type('#set-adultmodels', 'anthropic/claude-haiku-5.5\nopenai/gpt-6.1-terra');
    await click('#parents-body .settings button[type=submit]');
    await waitFor('document.querySelector(".sticky-actions .form-msg").textContent.includes("Gespeichert")');
    await click('#parents-close');
    await waitFor('!document.getElementById("parents-dialog").open');
    await send('Page.navigate', { url: base });
    await waitFor('document.readyState === "complete" && !document.getElementById("composer").hidden && document.getElementById("model-select")');
    if (await evaluate('return Boolean(document.querySelector("#chat .mode-card"))')) throw new Error('Startseite statt direkt Assistent');
    const opts = await evaluate('return [...document.querySelectorAll("#model-select option")].map(o => o.value).join()');
    if (opts !== ',anthropic/claude-haiku-5.5,openai/gpt-6.1-terra') throw new Error('Modelle: ' + opts);
    await evaluate('const s = document.getElementById("model-select"); s.value = "anthropic/claude-haiku-5.5"; s.dispatchEvent(new Event("change")); return true;');
    await type('#composer-input', 'Hallo');
    await click('#send-btn');
    await waitFor('!document.getElementById("send-btn").classList.contains("is-stop") && document.querySelector(".msg-assistant")', 6000);
    const body = await evaluate('return window.__mock.requests.filter(r => r.url.endsWith("/chat/completions")).pop().body');
    if (body.model !== 'anthropic/claude-haiku-5.5') throw new Error('Modell: ' + body.model);
    if (body.messages[0].content.includes('Kummer')) throw new Error('Kinder-Regeln im Erwachsenen-Prompt');
    await click('.segmented-btn[data-value="expert"]');
    if (!(await evaluate('return document.getElementById("model-select").disabled'))) throw new Error('Modellwahl bei Experte aktiv');
    await shot('15-erwachsen');
  });

  if (errors.length) results.push('\nBrowser-Fehler:\n' + errors.map((e) => '  ' + e).join('\n'));
  if (errors.length) failed++;
  exitCode = failed ? 1 : 0;
  ws.close();
} catch (e) {
  console.error(e);
} finally {
  console.log(results.join('\n'));
  console.log(exitCode === 0 ? '\nPASS' : '\nFAIL');
  proc.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
  process.exit(exitCode);
}

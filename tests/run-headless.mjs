// Startet die Browser-Tests in headless Chrome und gibt das Ergebnis aus.
// Voraussetzung: lokaler Server läuft, z. B. `python3 -m http.server 8765`
// Aufruf: node tests/run-headless.mjs [url]

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] || 'http://localhost:8765/tests/';
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'kki-test-'));

const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* noch nicht bereit */ }
    await sleep(200);
  }
  throw new Error('Chrome nicht erreichbar');
}

let exitCode = 1;
try {
  const ws = new WebSocket(await cdpTarget());
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') logs.push('Exception: ' + JSON.stringify(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') logs.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });

  const deadline = Date.now() + 60000;
  let title = '';
  while (Date.now() < deadline) {
    const r = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    title = r.result?.result?.value || '';
    if (/^(PASS|FAIL)/.test(title)) break;
    await sleep(300);
  }
  const r = await send('Runtime.evaluate', {
    expression: '[...document.querySelectorAll("#results li")].map(li => li.textContent).join("\\n")',
    returnByValue: true,
  });
  console.log(r.result?.result?.value || '(keine Ergebnisse)');
  if (logs.length) console.log('\nBrowser-Meldungen:\n' + logs.join('\n'));
  console.log('\n' + (title || 'TIMEOUT'));
  exitCode = title.startsWith('PASS') ? 0 : 1;
  ws.close();
} catch (e) {
  console.error(e);
} finally {
  proc.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
  process.exit(exitCode);
}

// Kleiner, sicherer Markdown-Renderer.
// Erzeugt ausschließlich DOM-Knoten über createElement/textContent.
// Es wird nie innerHTML verwendet, daher kein XSS durch Modell-Ausgaben.
//
// Unterstützt: Überschriften (#–###), Absätze mit Zeilenumbrüchen, **fett**,
// *kursiv*, ~~durchgestrichen~~, `Code`, ```Codeblöcke```, Listen (-, *, +, 1.),
// verschachtelte Listen (eine Ebene per Einrückung), > Zitate, ---, Tabellen,
// [Links](https://…) nur für http(s) und mailto.

const SAFE_URL = /^(https?:|mailto:)/i;

function el(tag, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

// ---------- Inline ----------

// Reihenfolge = Priorität bei gleicher Startposition.
const INLINE_RULES = [
  { re: /`([^`\n]+)`/, make: (m) => code(m[1]) },
  { re: /\[([^\]\n]+)\]\(([^)\s]+)\)/, make: (m) => link(m[1], m[2]) },
  { re: /\*\*(?=\S)([\s\S]*?\S)\*\*/, make: (m) => wrap('strong', m[1]) },
  { re: /__(?=\S)([\s\S]*?\S)__/, make: (m) => wrap('strong', m[1]) },
  { re: /~~(?=\S)([\s\S]*?\S)~~/, make: (m) => wrap('del', m[1]) },
  { re: /\*(?=[^\s*])([^*\n]*?[^\s*])\*/, make: (m) => wrap('em', m[1]) },
  { re: /(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/, make: (m) => wrap('em', m[2]), lead: (m) => m[1] },
];

function code(t) {
  const c = el('code');
  c.textContent = t;
  return c;
}

function wrap(tag, inner) {
  const e = el(tag);
  appendInline(e, inner);
  return e;
}

function link(label, url) {
  if (!SAFE_URL.test(url)) {
    const s = el('span');
    s.textContent = label;
    return s;
  }
  const a = el('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  appendInline(a, label);
  return a;
}

/** Hängt Inline-Markdown als Knoten an parent an. */
export function appendInline(parent, text) {
  let rest = String(text);
  while (rest) {
    let best = null;
    for (const rule of INLINE_RULES) {
      const m = rule.re.exec(rest);
      if (!m) continue;
      const leadLen = rule.lead ? rule.lead(m).length : 0;
      const start = m.index + leadLen;
      if (!best || start < best.start) best = { rule, m, start, leadLen };
    }
    if (!best) {
      parent.appendChild(document.createTextNode(rest));
      break;
    }
    if (best.start > 0) parent.appendChild(document.createTextNode(rest.slice(0, best.start)));
    parent.appendChild(best.rule.make(best.m));
    rest = rest.slice(best.m.index + best.m[0].length);
  }
}

/** Inline-Text mit Zeilenumbrüchen (<br>) anhängen. */
function appendLines(parent, lines) {
  lines.forEach((line, i) => {
    if (i > 0) parent.appendChild(el('br'));
    appendInline(parent, line);
  });
}

// ---------- Blöcke ----------

const RE_FENCE = /^\s*(```|~~~)\s*([\w+-]*)\s*$/;
const RE_HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RE_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const RE_QUOTE = /^\s{0,3}>\s?(.*)$/;
const RE_UL = /^(\s*)[-*+]\s+(.*)$/;
const RE_OL = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const RE_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function isBlank(l) {
  return !l || !l.trim();
}

function startsBlock(l) {
  return RE_FENCE.test(l) || RE_HEADING.test(l) || RE_HR.test(l) || RE_QUOTE.test(l) || RE_UL.test(l) || RE_OL.test(l);
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function parseList(lines, i, ordered) {
  const re = ordered ? RE_OL : RE_UL;
  const first = lines[i].match(re);
  const baseIndent = first[1].length;
  const list = el(ordered ? 'ol' : 'ul');
  if (ordered && first[2] !== '1') list.start = parseInt(first[2], 10);

  let li = null;
  let sub = null; // Unterliste-Zeilen sammeln
  const flushSub = () => {
    if (sub && li) li.appendChild(renderBlocks(sub));
    sub = null;
  };

  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(re);
    const other = line.match(ordered ? RE_UL : RE_OL);
    if (m && m[1].length <= baseIndent) {
      flushSub();
      li = el('li');
      appendInline(li, ordered ? m[3] : m[2]);
      list.appendChild(li);
      i++;
    } else if ((m || other) && (m || other)[1].length > baseIndent) {
      (sub = sub || []).push(line.slice(Math.min(line.length, baseIndent + 2)));
      i++;
    } else if (!isBlank(line) && /^\s+\S/.test(line) && li) {
      // Fortsetzungszeile eines Punktes
      if (sub) sub.push(line.trim());
      else {
        li.appendChild(el('br'));
        appendInline(li, line.trim());
      }
      i++;
    } else if (isBlank(line) && i + 1 < lines.length && (re.test(lines[i + 1]) || /^\s+\S/.test(lines[i + 1]))) {
      i++; // lockere Liste
    } else break;
  }
  flushSub();
  return { node: list, next: i };
}

/** Rendert Markdown-Text in ein DocumentFragment. */
export function renderBlocks(input) {
  const lines = Array.isArray(input) ? input : String(input || '').replace(/\r\n?/g, '\n').split('\n');
  const frag = document.createDocumentFragment();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i++;
      continue;
    }

    // Codeblock (auch unvollständig während des Streamings)
    let m = line.match(RE_FENCE);
    if (m) {
      const fence = m[1];
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) buf.push(lines[i++]);
      i++; // schließender Zaun
      const pre = el('pre');
      const c = el('code');
      if (m[2]) c.dataset.lang = m[2];
      c.textContent = buf.join('\n');
      pre.appendChild(c);
      frag.appendChild(pre);
      continue;
    }

    m = line.match(RE_HEADING);
    if (m) {
      const h = el('h' + Math.min(6, m[1].length + 2)); // # -> h3, damit es im Chat nicht riesig wird
      appendInline(h, m[2]);
      frag.appendChild(h);
      i++;
      continue;
    }

    if (RE_HR.test(line)) {
      frag.appendChild(el('hr'));
      i++;
      continue;
    }

    if (RE_QUOTE.test(line)) {
      const buf = [];
      while (i < lines.length && RE_QUOTE.test(lines[i])) buf.push(lines[i++].match(RE_QUOTE)[1]);
      const bq = el('blockquote');
      bq.appendChild(renderBlocks(buf));
      frag.appendChild(bq);
      continue;
    }

    if (RE_UL.test(line) || RE_OL.test(line)) {
      const r = parseList(lines, i, RE_OL.test(line) && !RE_UL.test(line));
      frag.appendChild(r.node);
      i = r.next;
      continue;
    }

    // Tabelle: Kopfzeile + Trennzeile
    if (line.includes('|') && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1])) {
      const wrapDiv = el('div', 'md-table');
      const table = el('table');
      const thead = el('thead');
      const tr = el('tr');
      for (const cell of splitRow(line)) {
        const th = el('th');
        appendInline(th, cell);
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      table.appendChild(thead);
      const tbody = el('tbody');
      i += 2;
      while (i < lines.length && lines[i].includes('|') && !isBlank(lines[i])) {
        const row = el('tr');
        for (const cell of splitRow(lines[i])) {
          const td = el('td');
          appendInline(td, cell);
          row.appendChild(td);
        }
        tbody.appendChild(row);
        i++;
      }
      table.appendChild(tbody);
      wrapDiv.appendChild(table);
      frag.appendChild(wrapDiv);
      continue;
    }

    // Absatz
    const buf = [];
    while (i < lines.length && !isBlank(lines[i]) && (buf.length === 0 || !startsBlock(lines[i]))) {
      buf.push(lines[i]);
      i++;
    }
    const p = el('p');
    appendLines(p, buf);
    frag.appendChild(p);
  }
  return frag;
}

/** Ersetzt den Inhalt von target durch gerendertes Markdown. */
export function renderInto(target, text) {
  target.replaceChildren(renderBlocks(text));
}

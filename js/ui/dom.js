// Kleine DOM-Helfer. Text wird immer über textContent gesetzt.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * h('button', { class: 'btn', onclick: fn, 'aria-label': 'x' }, 'Text', child)
 * Attribute mit on* werden als Event-Listener gesetzt, false/null ausgelassen.
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

// Strichzeichnungen im Stil 24x24, Farbe über currentColor.
const ICONS = {
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  gear: [
    'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  ],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  check: ['M5 12l5 5 9-10'],
  photo: ['M4 7h3l2-3h6l2 3h3v13H4z', 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  send: ['M4 12l16-8-6 16-2-7z'],
  stop: ['M7 7h10v10H7z'],
  eye: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  download: ['M12 4v11', 'M7 10l5 5 5-5', 'M5 20h14'],
  dots: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  pin: ['M9 4h6', 'M10 4v6l-3 4h10l-3-4V4', 'M12 14v6'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  // Mode glyphs for the modern theme
  homework: ['M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z', 'M4 21V5', 'M8 7h6', 'M8 11h4'],
  writing: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
  chat: ['M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'],
  assistant: ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z'],
  english: ['M4 5h7', 'M7.5 5v1.5', 'M5 13c3.5-1.5 5-4 5.5-7', 'M5.5 9c1 2 2.6 3.4 4.5 4', 'M12 20l4-9 4 9', 'M13.3 17h5.4'],
  norsk: ['M3 6h18v12H3z', 'M8 6v12', 'M3 12h18'],
  paint: ['M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3 3h-2a2 2 0 0 0-1.5 3.3A1.6 1.6 0 0 1 12 21z', 'M7.5 11h.01', 'M10.5 7.5h.01', 'M15 7.5h.01'],
  image: ['M4 4h16v16H4z', 'M4 16l5-5 5 5', 'M13 14l2-2 5 5', 'M15 8.5h.01'],
  sun: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  plus: ['M12 5v14', 'M5 12h14'],
  up: ['M12 19V5', 'M6 11l6-6 6 6'],
  down: ['M12 5v14', 'M6 13l6 6 6-6'],
};

/** Current visual theme, set on <html data-theme> by app.js. */
export function isModernTheme() {
  return document.documentElement.dataset.theme === 'modern';
}

/**
 * Mode icon: colourful SVG file in the playful theme, a line glyph in the
 * modern theme (colour follows the mode colour via currentColor).
 */
export function modeIcon(mode, size, cls = '') {
  if (isModernTheme() && mode.glyph) {
    return h('span', { class: ('mode-glyph ' + cls).trim(), dataset: { mode: mode.id } }, icon(mode.glyph, Math.round(size * 0.55)));
  }
  return h('img', { src: mode.icon, alt: '', class: cls || false, width: size, height: size });
}

export function icon(name, size = 24) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name] || []) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

/** Setzt das Icon eines Buttons (ersetzt vorhandenen Inhalt). */
export function setIcon(button, name, size) {
  button.replaceChildren(icon(name, size));
}

/** Text in die Zwischenablage, mit Fallback. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { class: 'visually-hidden' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/** Datei-Download aus Blob. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Verwaltet Object-URLs für Bilder aus dem Store, damit sie wieder freigegeben werden. */
export class BlobUrls {
  constructor() {
    this.map = new Map();
  }
  async get(blobId, loader) {
    if (this.map.has(blobId)) return this.map.get(blobId);
    const blob = await loader(blobId);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    this.map.set(blobId, url);
    return url;
  }
  clear() {
    for (const url of this.map.values()) URL.revokeObjectURL(url);
    this.map.clear();
  }
}

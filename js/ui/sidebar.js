// Seitenleiste: Chatliste (angeheftet / übrige), Neuer Chat, Chat-Menü, Sichern.

import { h, icon } from './dom.js';
import { getMode } from '../modes.js';

export function createSidebar({ onSelect, onNew, onPin, onRename, onDelete, onExport }) {
  const list = document.getElementById('chat-list');
  const empty = document.getElementById('chat-list-empty');
  document.getElementById('new-chat').addEventListener('click', onNew);
  document.getElementById('export-chats').addEventListener('click', onExport);

  const menu = createChatMenu();
  let focusMenuOf = null; // nach Anheften den Menüknopf desselben Chats wieder fokussieren

  function item(c, activeId) {
    const mode = getMode(c.modeId);
    const active = c.id === activeId;
    const menuBtn = h(
      'button',
      {
        type: 'button',
        class: 'icon-btn chat-item-menu',
        'aria-label': `Mehr zu „${c.title}“`,
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        onclick: () =>
          menu.open(menuBtn, [
            c.pinned
              ? { label: 'Nicht mehr anheften', icon: 'pin', run: () => ((focusMenuOf = c.id), onPin(c, false)) }
              : { label: 'Anheften', icon: 'pin', run: () => ((focusMenuOf = c.id), onPin(c, true)) },
            { label: 'Umbenennen', icon: 'edit', run: () => onRename(c) },
            { label: 'Löschen', icon: 'trash', danger: true, run: () => onDelete(c) },
          ]),
      },
      icon('dots', 22),
    );
    return h(
      'li',
      { class: 'chat-item' + (active ? ' is-active' : '') + (c.pinned ? ' is-pinned' : ''), dataset: { id: c.id } },
      h(
        'button',
        {
          type: 'button',
          class: 'chat-item-open',
          'aria-current': active ? 'true' : false,
          onclick: () => onSelect(c.id),
        },
        mode ? h('img', { src: mode.icon, alt: '', class: 'chat-item-icon', width: 24, height: 24 }) : null,
        h('span', { class: 'chat-item-title' }, c.title),
        c.pinned ? h('span', { class: 'chat-item-pin', title: 'Angeheftet' }, icon('pin', 16), h('span', { class: 'visually-hidden' }, ' (angeheftet)')) : null,
      ),
      menuBtn,
    );
  }

  function group(title, chats, activeId) {
    if (!chats.length) return [];
    const id = 'chat-group-' + title.toLowerCase();
    // replaceChildren() würde null als Text „null“ einfügen, deshalb nur echte Knoten.
    return [
      ...(title ? [h('h2', { class: 'chat-group-title', id }, title)] : []),
      h('ul', { class: 'chat-list', 'aria-labelledby': title ? id : false }, ...chats.map((c) => item(c, activeId))),
    ];
  }

  function render(chats, activeId) {
    menu.close();
    const pinned = chats.filter((c) => c.pinned);
    const rest = chats.filter((c) => !c.pinned);
    list.replaceChildren(
      ...group(pinned.length ? 'Angeheftet' : '', pinned, activeId),
      ...group(pinned.length && rest.length ? 'Chats' : '', rest, activeId),
    );
    empty.hidden = chats.length > 0;
    if (focusMenuOf) {
      const btn = list.querySelector(`.chat-item[data-id="${CSS.escape(focusMenuOf)}"] .chat-item-menu`);
      if (btn) btn.focus();
      focusMenuOf = null;
    }
  }

  return { render };
}

/**
 * Ein gemeinsames Aufklappmenü (Popover-API: Klick daneben und Escape
 * schließen es). Pfeiltasten wechseln den Eintrag, Fokus kehrt zum Knopf zurück.
 */
function createChatMenu() {
  const el = h('div', { class: 'chat-menu', role: 'menu', popover: 'auto', id: 'chat-menu' });
  document.body.appendChild(el);
  let trigger = null;
  let lastClosed = { button: null, at: 0 };

  // beforetoggle läuft synchron, auch beim Schließen durch Klick daneben oder
  // Escape. So erkennt open(), dass derselbe Knopf das Menü gerade geschlossen hat.
  el.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'closed' || !trigger) return;
    const button = trigger;
    trigger = null;
    button.setAttribute('aria-expanded', 'false');
    lastClosed = { button, at: performance.now() };
    // Fokus zurück zum Knopf, außer eine Aktion (Dialog) hat ihn übernommen.
    setTimeout(() => {
      if (el.matches(':popover-open')) return;
      const a = document.activeElement;
      if ((!a || a === document.body || el.contains(a)) && button.isConnected) button.focus();
    }, 0);
  });

  el.addEventListener('keydown', (e) => {
    const items = [...el.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
    else if (e.key === 'Home') items[0].focus();
    else if (e.key === 'End') items[items.length - 1].focus();
    else if (e.key === 'Tab') close();
    else return;
    e.preventDefault();
  });

  function open(button, entries) {
    const wasOpenHere = trigger === button || (lastClosed.button === button && performance.now() - lastClosed.at < 400);
    close();
    if (wasOpenHere) return; // zweiter Klick auf denselben Knopf schließt nur
    trigger = button;
    el.replaceChildren(
      ...entries.map((en) =>
        h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            class: 'chat-menu-item' + (en.danger ? ' is-danger' : ''),
            onclick: () => {
              close();
              en.run();
            },
          },
          icon(en.icon, 18),
          h('span', {}, en.label),
        ),
      ),
    );
    el.showPopover();
    button.setAttribute('aria-expanded', 'true');
    place(button);
    el.querySelector('[role="menuitem"]').focus();
  }

  function place(button) {
    const r = button.getBoundingClientRect();
    const m = el.getBoundingClientRect();
    const below = r.bottom + 4 + m.height <= window.innerHeight;
    el.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - 4 - m.height)) + 'px';
    el.style.left = Math.max(8, Math.min(r.right - m.width, window.innerWidth - m.width - 8)) + 'px';
  }

  function close() {
    if (el.matches(':popover-open')) el.hidePopover();
  }

  return { open, close };
}

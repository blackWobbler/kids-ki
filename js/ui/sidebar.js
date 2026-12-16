// Seitenleiste: Chatliste, Neuer Chat, Löschen, Sichern.

import { h, icon } from './dom.js';
import { getMode } from '../modes.js';

export function createSidebar({ onSelect, onNew, onDelete, onExport }) {
  const list = document.getElementById('chat-list');
  const empty = document.getElementById('chat-list-empty');
  document.getElementById('new-chat').addEventListener('click', onNew);
  document.getElementById('export-chats').addEventListener('click', onExport);

  function render(chats, activeId) {
    list.replaceChildren(
      ...chats.map((c) => {
        const mode = getMode(c.modeId);
        const active = c.id === activeId;
        return h(
          'li',
          { class: 'chat-item' + (active ? ' is-active' : '') },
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
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn chat-item-delete',
              'aria-label': `Chat „${c.title}" löschen`,
              onclick: () => onDelete(c),
            },
            icon('trash', 20),
          ),
        );
      }),
    );
    empty.hidden = chats.length > 0;
  }

  return { render };
}

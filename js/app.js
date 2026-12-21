// Einstieg: verbindet Kernmodule und Oberfläche.

import * as store from './store.js';
import * as settings from './settings.js';
import { getMode, tilesFor } from './modes.js';
import { startChat, sendMessage } from './chat-service.js';
import { createSidebar } from './ui/sidebar.js';
import { createChatView } from './ui/chat.js';
import { createComposer } from './ui/composer.js';
import { createParents } from './ui/parents.js';
import { createSeason } from './ui/season.js';
import { confirmDialog, textDialog } from './ui/dialogs.js';
import { setIcon, h, downloadBlob, modeIcon } from './ui/dom.js';
import { texts } from './texts.js';
import { getKeyInfo } from './api.js';
import { AGE_GROUPS } from './config.js';

const state = {
  chat: null, // geöffneter Chat (aus dem Store)
  draftModeId: null, // Modus gewählt, Chat wird erst beim ersten Senden angelegt
  run: null, // { chatId, handle }
};

const appEl = document.getElementById('app');
const modeLabel = document.getElementById('mode-label');
const toggleBtn = document.getElementById('toggle-sidebar');

const chatView = createChatView({ onEditImage: (blobId, url) => composer.setEditTarget({ blobId, url }) });
const composer = createComposer({ onSend: send, onStop: stop, onOptionsChange: persistChatOptions });
const sidebar = createSidebar({
  onSelect: openChat,
  onNew: showHome,
  onPin: pinChat,
  onRename: renameChat,
  onDelete: removeChat,
  onExport: exportChats,
});
const parents = createParents({ onChanged: refreshAfterSettings });
const season = createSeason();

// ---------- Kopfzeile & Seitenleiste ----------

setIcon(toggleBtn, 'menu');
setIcon(document.getElementById('open-parents'), 'gear');
document.getElementById('open-parents').addEventListener('click', () => parents.open());

// ---------- Theme ----------

const themeBtn = document.getElementById('theme-toggle');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

function isDark() {
  const pref = settings.getPref('colorScheme');
  return pref ? pref === 'dark' : darkQuery.matches;
}

/** Playful (kids) or modern (teens, adults); colour scheme: system or the topbar toggle. */
function applyTheme() {
  const root = document.documentElement;
  const theme = AGE_GROUPS[settings.getSettings().profile.ageGroup].theme;
  root.dataset.theme = theme;
  const dark = isDark();
  // Always resolved (pref or system), so the CSS only needs to key on the attribute.
  if (theme === 'modern') root.dataset.colorScheme = dark ? 'dark' : 'light';
  else delete root.dataset.colorScheme;
  themeBtn.hidden = theme !== 'modern';
  setIcon(themeBtn, dark ? 'sun' : 'moon');
  themeBtn.setAttribute('aria-label', dark ? 'Helles Design' : 'Dunkles Design');
  themeBtn.title = dark ? 'Helles Design' : 'Dunkles Design';
  // Dark mode shows its own night picture, so the sidebar image may need to change.
  season.refresh();
}

themeBtn.addEventListener('click', () => {
  const next = isDark() ? 'light' : 'dark';
  // Back to "follow the system" when the choice matches the system anyway.
  settings.setPref('colorScheme', next === (darkQuery.matches ? 'dark' : 'light') ? null : next);
  applyTheme();
});
darkQuery.addEventListener('change', applyTheme);

function setSidebar(open) {
  appEl.classList.toggle('sidebar-closed', !open);
  toggleBtn.setAttribute('aria-expanded', String(open));
  settings.setFlag('sidebarClosed', !open);
}
toggleBtn.addEventListener('click', () => setSidebar(appEl.classList.contains('sidebar-closed')));

function setModeLabel(mode) {
  const appTitle = AGE_GROUPS[settings.getSettings().profile.ageGroup].title;
  document.title = appTitle;
  modeLabel.replaceChildren(
    ...(mode ? [modeIcon(mode, 28), h('span', {}, mode.title)] : [h('span', {}, appTitle)]),
  );
  if (mode) appEl.dataset.mode = mode.id;
  else delete appEl.dataset.mode;
}

const backupHint = document.getElementById('backup-hint');
document.getElementById('backup-hint-ok').addEventListener('click', () => {
  settings.setFlag('backupHintDismissed');
  backupHint.hidden = true;
});

async function refreshSidebar() {
  const chats = await store.listChats();
  sidebar.render(chats, state.chat && state.chat.id);
  backupHint.hidden = settings.getFlag('backupHintDismissed') || chats.length < 3;
}

// ---------- KI-Guthaben ----------

const budgetEl = document.getElementById('budget');
const usd = (n) => Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'USD' });
let budgetSeq = 0;

/** Zeigt dem Kind, wie viel Guthaben noch übrig ist (Fehler: Anzeige ausblenden). */
async function refreshBudget() {
  const seq = ++budgetSeq;
  const { apiKey } = settings.getSettings();
  if (!settings.isConfigured()) {
    budgetEl.hidden = true;
    return;
  }
  try {
    const info = await getKeyInfo(apiKey);
    if (seq !== budgetSeq) return;
    const T = texts();
    let value;
    if (typeof info.limitUsd === 'number' && typeof info.remainingUsd === 'number') {
      value = T.budget.value.replace('{rest}', usd(Math.max(0, info.remainingUsd))).replace('{limit}', usd(info.limitUsd));
    } else if (typeof info.usageMonthly === 'number') {
      value = T.budget.valueNoLimit.replace('{used}', usd(info.usageMonthly));
    } else {
      budgetEl.hidden = true;
      return;
    }
    budgetEl.replaceChildren(h('strong', {}, T.budget.title), h('span', {}, value));
    budgetEl.hidden = false;
  } catch {
    if (seq === budgetSeq) budgetEl.hidden = true;
  }
}

/** „Heute kannst du noch n Bilder malen.“ */
function paintNote() {
  const T = texts();
  const n = settings.imagesLeftToday();
  if (n <= 0) return T.paint.none;
  return n === 1 ? T.paint.leftOne : T.paint.left.replace('{n}', String(n));
}

// ---------- Ansichten ----------

function stopRunning() {
  if (state.run) state.run.handle.abort();
}

function showHome() {
  stopRunning();
  applyTheme();
  state.chat = null;
  state.draftModeId = null;
  const s = settings.getSettings();
  const modes = tilesFor(s);
  season.refresh();
  // Exactly one tile: skip the welcome screen and open that mode directly.
  if (modes.length === 1 && settings.isConfigured()) {
    pickMode(modes[0].id);
    refreshSidebar();
    return;
  }
  setModeLabel(null);
  composer.show(false);
  chatView.showWelcome({
    name: s.profile.name,
    modes,
    configured: settings.isConfigured(),
    onPick: pickMode,
  });
  refreshSidebar();
}

function pickMode(modeId) {
  const mode = getMode(modeId);
  state.chat = null;
  state.draftModeId = modeId;
  setModeLabel(mode);
  chatView.showChat({ mode, messages: [], note: paintNote() });
  composer.setMode(mode, { chat: null, settings: settings.getSettings() });
  composer.show(true);
  composer.setBusy(false);
  composer.setEnabled(settings.isConfigured());
  composer.focus();
}

async function openChat(id) {
  stopRunning();
  const chat = await store.getChat(id);
  if (!chat) return refreshSidebar();
  const mode = getMode(chat.modeId);
  state.chat = chat;
  state.draftModeId = null;
  setModeLabel(mode);
  chatView.showChat({ mode, messages: await store.getMessages(id), note: paintNote() });
  composer.setMode(mode, { chat, settings: settings.getSettings() });
  composer.show(true);
  composer.setBusy(false);
  // Chats eines später abgeschalteten Modus bleiben lesbar, aber ohne Eingabe.
  composer.setEnabled(settings.isConfigured() && mode.enabled);
  composer.focus();
  refreshSidebar();
  if (matchMedia('(max-width: 900px)').matches) setSidebar(false);
}

async function pinChat(chat, pinned) {
  const updated = await store.updateChat(chat.id, { pinned }, { touch: false });
  if (updated && state.chat && state.chat.id === chat.id) state.chat = updated;
  refreshSidebar();
}

async function renameChat(chat) {
  const title = await textDialog('Neuer Name für den Chat', { value: chat.title, maxLength: 40 });
  if (!title || title === chat.title) return;
  const updated = await store.updateChat(chat.id, { title, titleCustom: true }, { touch: false });
  if (updated && state.chat && state.chat.id === chat.id) state.chat = updated;
  refreshSidebar();
}

async function removeChat(chat) {
  const ok = await confirmDialog(`Den Chat „${chat.title}“ wirklich löschen?`, { ok: 'Löschen' });
  if (!ok) return;
  if (state.run && state.run.chatId === chat.id) stopRunning();
  await store.deleteChat(chat.id);
  if (state.chat && state.chat.id === chat.id) showHome();
  else refreshSidebar();
}

async function exportChats() {
  const data = await store.exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(blob, `meine-chats-${date}.json`);
}

function refreshAfterSettings() {
  // Nach Änderungen im Elternbereich: aktuelle Ansicht neu aufbauen.
  applyTheme();
  refreshBudget();
  if (state.chat) openChat(state.chat.id);
  else if (state.draftModeId && settings.isConfigured()) pickMode(state.draftModeId);
  else showHome();
}

// ---------- Senden ----------

/** Assistant chat: thinking level or model changed in an open chat. */
async function persistChatOptions({ thinking, model }) {
  if (!state.chat) return;
  const patch = { thinking: thinking && thinking !== 'normal' ? thinking : null, model: model || null };
  const updated = await store.updateChat(state.chat.id, patch, { touch: false });
  if (updated && state.chat && state.chat.id === updated.id) state.chat = updated;
}

async function send(text, images, editBlobId, opts = {}) {
  if (state.run) return;
  if (!settings.isConfigured()) {
    composer.say(texts().errors.notConfigured);
    return;
  }
  composer.setBusy(true);
  try {
    if (!state.chat) {
      state.chat = await startChat(state.draftModeId, { thinking: opts.thinking, model: opts.model });
      state.draftModeId = null;
    }
    const chatId = state.chat.id;
    const isCurrent = () => state.chat && state.chat.id === chatId;

    const handle = sendMessage({
      chat: state.chat,
      text,
      images,
      editBlobId,
      ...opts,
      onUpdate: ({ type, message }) => {
        if (!isCurrent()) return;
        if (type === 'user' || type === 'start') chatView.addMessage(message);
        else chatView.updateMessage(message, { immediate: type === 'end' });
        if (type === 'user') refreshSidebar();
      },
    });
    state.run = { chatId, handle };
    await handle.done;
    if (isCurrent()) state.chat = await store.getChat(chatId);
  } catch (e) {
    console.error(e);
    composer.say(texts().errors.unknown);
  } finally {
    state.run = null;
    composer.setBusy(false);
    refreshSidebar();
    chatView.setIntroNote(paintNote());
    // OpenRouter verbucht Kosten mit Verzögerung (bei Bildern länger), daher zweimal.
    setTimeout(refreshBudget, 3000);
    setTimeout(refreshBudget, 20000);
    composer.focus();
  }
}

function stop() {
  stopRunning();
}

// ---------- Start ----------

async function init() {
  try {
    await store.repairInterrupted();
  } catch (e) {
    console.error(e);
    applyTheme();
    chatView.showWelcome({ name: '', modes: [], configured: false, onPick: () => {} });
    return;
  }
  const narrow = matchMedia('(max-width: 900px)').matches;
  setSidebar(!(settings.getFlag('sidebarClosed') || narrow));
  showHome();
  refreshBudget();
}

// Laufende Antwort beim Schließen sauber abbrechen (Teiltext ist gespeichert).
window.addEventListener('pagehide', stopRunning);

init();

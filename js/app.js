// Einstieg: verbindet Kernmodule und Oberfläche.

import * as store from './store.js';
import * as settings from './settings.js';
import { enabledModes, getMode } from './modes.js';
import { startChat, sendMessage } from './chat-service.js';
import { createSidebar } from './ui/sidebar.js';
import { createChatView } from './ui/chat.js';
import { createComposer } from './ui/composer.js';
import { createParents } from './ui/parents.js';
import { confirmDialog, textDialog } from './ui/dialogs.js';
import { setIcon, h, downloadBlob } from './ui/dom.js';
import { TEXTS } from './texts.js';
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
const composer = createComposer({ onSend: send, onStop: stop });
const sidebar = createSidebar({
  onSelect: openChat,
  onNew: showHome,
  onPin: pinChat,
  onRename: renameChat,
  onDelete: removeChat,
  onExport: exportChats,
});
const parents = createParents({ onChanged: refreshAfterSettings });

// ---------- Kopfzeile & Seitenleiste ----------

setIcon(toggleBtn, 'menu');
setIcon(document.getElementById('open-parents'), 'gear');
document.getElementById('open-parents').addEventListener('click', () => parents.open());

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
    ...(mode ? [h('img', { src: mode.icon, alt: '', width: 28, height: 28 }), h('span', {}, mode.title)] : [h('span', {}, appTitle)]),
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
    let value;
    if (typeof info.limitUsd === 'number' && typeof info.remainingUsd === 'number') {
      value = TEXTS.budget.value.replace('{rest}', usd(Math.max(0, info.remainingUsd))).replace('{limit}', usd(info.limitUsd));
    } else if (typeof info.usageMonthly === 'number') {
      value = TEXTS.budget.valueNoLimit.replace('{used}', usd(info.usageMonthly));
    } else {
      budgetEl.hidden = true;
      return;
    }
    budgetEl.replaceChildren(h('strong', {}, TEXTS.budget.title), h('span', {}, value));
    budgetEl.hidden = false;
  } catch {
    if (seq === budgetSeq) budgetEl.hidden = true;
  }
}

/** „Heute kannst du noch n Bilder malen.“ */
function paintNote() {
  const n = settings.imagesLeftToday();
  if (n <= 0) return TEXTS.paint.none;
  return n === 1 ? TEXTS.paint.leftOne : TEXTS.paint.left.replace('{n}', String(n));
}

// ---------- Ansichten ----------

function stopRunning() {
  if (state.run) state.run.handle.abort();
}

function showHome() {
  stopRunning();
  state.chat = null;
  state.draftModeId = null;
  setModeLabel(null);
  composer.show(false);
  chatView.showWelcome({
    name: settings.getSettings().profile.name,
    // Bilder pro Tag = 0 blendet Malen aus.
    modes: enabledModes().filter((m) => !(m.capabilities.imageOut && settings.getSettings().limits.imagesPerDay === 0)),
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
  composer.setMode(mode);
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
  composer.setMode(mode);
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
  refreshBudget();
  if (state.chat) openChat(state.chat.id);
  else if (state.draftModeId && settings.isConfigured()) pickMode(state.draftModeId);
  else showHome();
}

// ---------- Senden ----------

async function send(text, images, editBlobId) {
  if (state.run) return;
  if (!settings.isConfigured()) {
    composer.say(TEXTS.errors.notConfigured);
    return;
  }
  composer.setBusy(true);
  try {
    if (!state.chat) {
      state.chat = await startChat(state.draftModeId);
      state.draftModeId = null;
    }
    const chatId = state.chat.id;
    const isCurrent = () => state.chat && state.chat.id === chatId;

    const handle = sendMessage({
      chat: state.chat,
      text,
      images,
      editBlobId,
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
    composer.say(TEXTS.errors.unknown);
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

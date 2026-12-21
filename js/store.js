// IndexedDB-Speicher für Chats, Nachrichten und Bilder.
//
// chats    { id, title, modeId, createdAt, updatedAt, pinned?, titleCustom? }
// messages { id, chatId, role, parts[], status, createdAt }   Index: chatId
// blobs    { id, mime, blob, createdAt }
//
// parts: { type: 'text', text } | { type: 'image_in', blobId } | { type: 'image_out', blobId }
// status: 'done' | 'streaming' | 'aborted' | 'error'

import { APP } from './config.js';

let dbPromise = null;
let lastTs = 0;

// Streng monoton steigender Zeitstempel, damit die Reihenfolge eindeutig ist.
function stamp() {
  lastTs = Math.max(Date.now(), lastTs + 1);
  return lastTs;
}

export function newId() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// Migrationen pro DB-Version. Index = Zielversion.
const MIGRATIONS = {
  1(db) {
    const chats = db.createObjectStore('chats', { keyPath: 'id' });
    chats.createIndex('updatedAt', 'updatedAt');
    const messages = db.createObjectStore('messages', { keyPath: 'id' });
    messages.createIndex('chatId', 'chatId');
    db.createObjectStore('blobs', { keyPath: 'id' });
  },
};

export function openDb(name = APP.dbName, version = APP.dbVersion) {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (let v = e.oldVersion + 1; v <= version; v++) {
        if (MIGRATIONS[v]) MIGRATIONS[v](db, req.transaction);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Andere Tabs mit neuerer Version nicht blockieren.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
    req.onblocked = () => reject(new Error('Datenbank ist in einem anderen Tab geöffnet.'));
  });
  return dbPromise;
}

/** Nur für Tests: Verbindung schließen und vergessen. */
export async function _closeDb() {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  if (db) db.close();
  dbPromise = null;
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaktion abgebrochen'));
  });
}

async function tx(stores, mode, fn) {
  const db = await openDb();
  const t = db.transaction(stores, mode);
  fn(t);
  await txDone(t);
}

// ---------- Hilfen ----------

/** Chat-Titel aus dem ersten Satz, max. 40 Zeichen. */
export function titleFromText(text, max = 40) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Neuer Chat';
  const m = clean.match(/^(.+?[.!?])(\s|$)/);
  const first = m ? m[1] : clean;
  if (first.length <= max) return first;
  const cut = first.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.5 ? cut.slice(0, sp) : cut) + '…';
}

// ---------- Chats ----------

export async function createChat({ modeId, title = 'Neuer Chat', thinking, model }) {
  const now = stamp();
  const chat = { id: newId(), title, modeId, createdAt: now, updatedAt: now };
  // Assistant chat options (optional): thinking level and model override.
  if (thinking) chat.thinking = thinking;
  if (model) chat.model = model;
  await tx(['chats'], 'readwrite', (t) => t.objectStore('chats').add(chat));
  return chat;
}

export async function getChat(id) {
  const db = await openDb();
  return reqP(db.transaction('chats').objectStore('chats').get(id));
}

/** Alle Chats: angeheftete zuerst, innerhalb davon neueste zuerst. */
export async function listChats() {
  const db = await openDb();
  const all = await reqP(db.transaction('chats').objectStore('chats').getAll());
  return all.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
}

/**
 * @param {object} [o]
 * @param {boolean} [o.touch=true] false: updatedAt bleibt. Anheften und
 *   Umbenennen sollen die Reihenfolge nicht ändern, nur neue Nachrichten.
 */
export async function updateChat(id, patch, { touch = true } = {}) {
  let updated = null;
  await tx(['chats'], 'readwrite', (t) => {
    const os = t.objectStore('chats');
    os.get(id).onsuccess = (e) => {
      const cur = e.target.result;
      if (!cur) return;
      updated = { ...cur, ...patch, id, updatedAt: patch.updatedAt || (touch ? stamp() : cur.updatedAt) };
      os.put(updated);
    };
  });
  return updated;
}

/** Löscht Chat, alle Nachrichten und deren Bilder. */
export async function deleteChat(id) {
  await tx(['chats', 'messages', 'blobs'], 'readwrite', (t) => {
    t.objectStore('chats').delete(id);
    const msgs = t.objectStore('messages');
    const blobs = t.objectStore('blobs');
    msgs.index('chatId').openCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
      const cur = e.target.result;
      if (!cur) return;
      for (const p of cur.value.parts || []) if (p.blobId) blobs.delete(p.blobId);
      cur.delete();
      cur.continue();
    };
  });
}

// ---------- Nachrichten ----------

export async function addMessage(chatId, { role, parts, status = 'done', meta }) {
  const msg = { id: newId(), chatId, role, parts: parts || [], status, createdAt: stamp() };
  if (meta) msg.meta = meta;
  await tx(['messages', 'chats'], 'readwrite', (t) => {
    t.objectStore('messages').add(msg);
    const chats = t.objectStore('chats');
    chats.get(chatId).onsuccess = (e) => {
      const c = e.target.result;
      if (c) chats.put({ ...c, updatedAt: msg.createdAt });
    };
  });
  return msg;
}

export async function updateMessage(id, patch) {
  let updated = null;
  await tx(['messages'], 'readwrite', (t) => {
    const os = t.objectStore('messages');
    os.get(id).onsuccess = (e) => {
      const cur = e.target.result;
      if (!cur) return;
      updated = { ...cur, ...patch, id, chatId: cur.chatId, createdAt: cur.createdAt };
      os.put(updated);
    };
  });
  return updated;
}

/** Nachrichten eines Chats in zeitlicher Reihenfolge. */
export async function getMessages(chatId) {
  const db = await openDb();
  const idx = db.transaction('messages').objectStore('messages').index('chatId');
  const list = await reqP(idx.getAll(IDBKeyRange.only(chatId)));
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Nach einem Absturz/Neuladen hängen gebliebene 'streaming'-Nachrichten
 * auf 'aborted' setzen. Beim App-Start einmal aufrufen.
 */
export async function repairInterrupted() {
  let count = 0;
  await tx(['messages'], 'readwrite', (t) => {
    t.objectStore('messages').openCursor().onsuccess = (e) => {
      const cur = e.target.result;
      if (!cur) return;
      if (cur.value.status === 'streaming') {
        cur.update({ ...cur.value, status: 'aborted' });
        count++;
      }
      cur.continue();
    };
  });
  return count;
}

// ---------- Bilder ----------

export async function putBlob(blob) {
  const rec = { id: newId(), mime: blob.type || 'application/octet-stream', blob, createdAt: stamp() };
  await tx(['blobs'], 'readwrite', (t) => t.objectStore('blobs').add(rec));
  return rec.id;
}

export async function getBlob(id) {
  const db = await openDb();
  const rec = await reqP(db.transaction('blobs').objectStore('blobs').get(id));
  return rec ? rec.blob : null;
}

// ---------- Export / Löschen ----------

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Alle Chats inkl. Bilder als JSON-fähiges Objekt ("Meine Chats sichern"). */
export async function exportAll() {
  const chats = await listChats();
  const out = { app: APP.name, format: 1, exportedAt: new Date().toISOString(), chats: [] };
  for (const c of chats) {
    const messages = await getMessages(c.id);
    const msgsOut = [];
    for (const m of messages) {
      const parts = [];
      for (const p of m.parts) {
        if (p.blobId) {
          const b = await getBlob(p.blobId);
          parts.push({ type: p.type, dataUrl: b ? await blobToDataUrl(b) : null });
        } else parts.push(p);
      }
      msgsOut.push({ role: m.role, status: m.status, createdAt: m.createdAt, parts });
    }
    out.chats.push({ title: c.title, modeId: c.modeId, pinned: Boolean(c.pinned), createdAt: c.createdAt, messages: msgsOut });
  }
  return out;
}

export async function clearAll() {
  await tx(['chats', 'messages', 'blobs'], 'readwrite', (t) => {
    t.objectStore('chats').clear();
    t.objectStore('messages').clear();
    t.objectStore('blobs').clear();
  });
}

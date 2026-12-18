// Einstellungen in localStorage plus Eltern-PIN.
// Die PIN schützt vor versehentlichen Änderungen, nicht vor Angriffen:
// Der API-Key ist im Browser grundsätzlich auslesbar. Die echte Absicherung
// sind Budget und Modell-Allowlist bei OpenRouter.

import { APP, DEFAULT_MODELS, DEFAULT_LIMITS, PIN, AGE_GROUPS, AUTO_MODEL } from './config.js';
import { DEFAULT_PROMPTS } from './prompts.js';

const KEY_SETTINGS = APP.storagePrefix + 'settings';
const KEY_PIN = APP.storagePrefix + 'pin';
const KEY_PIN_STATE = APP.storagePrefix + 'pinState';
const KEY_LAST_ERROR = APP.storagePrefix + 'lastError';
const KEY_FLAGS = APP.storagePrefix + 'flags';
const KEY_IMAGE_COUNT = APP.storagePrefix + 'imageCount';
const KEY_LAST_REQUEST = APP.storagePrefix + 'lastRequest';

let storage = globalThis.localStorage;

/** Nur für Tests: anderes Storage-Objekt (getItem/setItem/removeItem/key/length) setzen. */
export function _setStorage(s) {
  storage = s;
}

function readJson(key, fallback) {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  storage.setItem(key, JSON.stringify(value));
}

function defaults() {
  return {
    settingsVersion: APP.settingsVersion,
    profile: { name: '', ageGroup: 'kind', age: AGE_GROUPS.kind.defaultAge, birthDate: '' },
    apiKey: '',
    models: { ...DEFAULT_MODELS },
    autoModels: false,
    limits: { ...DEFAULT_LIMITS },
    prompts: {}, // nur Abweichungen vom Standard
  };
}

/** Altersstufe aus dem Alter. */
export function ageGroupFor(age) {
  const n = Number(age);
  if (!Number.isFinite(n) || n <= 0) return 'kind';
  return n <= AGE_GROUPS.kind.maxAge ? 'kind' : 'teen';
}

/** Alter in vollen Jahren aus einem Geburtsdatum (YYYY-MM-DD); null bei ungültig oder Zukunft. */
export function ageFromBirthDate(birthDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthDate || ''));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const birth = new Date(year, month - 1, day);
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null;
  let age = now.getFullYear() - year;
  if (now.getMonth() < month - 1 || (now.getMonth() === month - 1 && now.getDate() < day)) age--;
  return age >= 0 ? age : null;
}

function withAgeGroup(profile, now = new Date()) {
  // Geburtsdatum geht vor; ohne es bleibt das gespeicherte Alter als Rückfall.
  const fromBirth = ageFromBirthDate(profile.birthDate, now);
  const age = fromBirth ?? (Math.round(Number(profile.age)) || AGE_GROUPS[profile.ageGroup]?.defaultAge || AGE_GROUPS.kind.defaultAge);
  return { ...profile, age, ageGroup: ageGroupFor(age) };
}

function migrate(s) {
  // Platz für künftige Migrationen: if (s.settingsVersion < 2) { ...; s.settingsVersion = 2; }
  return s;
}

/** Liefert die vollständigen Einstellungen (Defaults + Gespeichertes). */
export function getSettings() {
  const d = defaults();
  const saved = migrate(readJson(KEY_SETTINGS, {}));
  return {
    settingsVersion: APP.settingsVersion,
    // Früher waren Alter und Altersstufe getrennt einstellbar; jetzt zählt nur das Alter.
    profile: withAgeGroup({ ...d.profile, ...(saved.profile || {}) }),
    apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
    // Leere Einträge (z. B. Bild-Modell aus der Zeit vor dem Malen-Modus) -> Standard.
    // 'openrouter/auto' im Feld stammt aus der Zeit vor dem Schalter -> Standard.
    models: {
      ...d.models,
      ...Object.fromEntries(Object.entries(saved.models || {}).filter(([, v]) => typeof v === 'string' && v.trim() && v.trim() !== AUTO_MODEL)),
    },
    autoModels: saved.autoModels === true,
    limits: { ...d.limits, ...(saved.limits || {}) },
    prompts: { ...(saved.prompts || {}) },
  };
}

/** Teil-Update. Objekte (profile, models, limits) werden zusammengeführt. */
export function updateSettings(patch) {
  const cur = getSettings();
  const next = {
    ...cur,
    profile: withAgeGroup({ ...cur.profile, ...(patch.profile || {}) }),
    models: { ...cur.models, ...(patch.models || {}) },
    limits: { ...cur.limits, ...(patch.limits || {}) },
  };
  if (typeof patch.apiKey === 'string') next.apiKey = patch.apiKey.trim();
  if (typeof patch.autoModels === 'boolean') next.autoModels = patch.autoModels;
  next.limits = sanitizeLimits(next.limits);
  writeJson(KEY_SETTINGS, next);
  return next;
}

function sanitizeLimits(l) {
  const int = (v, min, max, def) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  };
  return {
    contextMessages: int(l.contextMessages, 2, 50, DEFAULT_LIMITS.contextMessages),
    imageTurns: int(l.imageTurns, 0, 10, DEFAULT_LIMITS.imageTurns),
    maxTokens: int(l.maxTokens, 100, 8000, DEFAULT_LIMITS.maxTokens),
    imagesPerDay: int(l.imagesPerDay, 0, 100, DEFAULT_LIMITS.imagesPerDay),
  };
}

/** Wirksamer Prompt-Text (eigene Version oder Standard). */
export function getPrompt(key) {
  const own = getSettings().prompts[key];
  if (typeof own === 'string') return own;
  return DEFAULT_PROMPTS[key] || '';
}

export function isPromptCustomized(key) {
  return typeof getSettings().prompts[key] === 'string';
}

export function setPrompt(key, text) {
  const s = getSettings();
  if (text === DEFAULT_PROMPTS[key]) delete s.prompts[key];
  else s.prompts[key] = String(text);
  writeJson(KEY_SETTINGS, s);
}

export function resetPrompt(key) {
  const s = getSettings();
  delete s.prompts[key];
  writeJson(KEY_SETTINGS, s);
}

/** App ist benutzbar, wenn Key, Name und PIN gesetzt sind. */
export function isConfigured() {
  const s = getSettings();
  return Boolean(s.apiKey && s.profile.name && isPinSet());
}

// ---------- PIN ----------

export function isPinSet() {
  const p = readJson(KEY_PIN, null);
  return Boolean(p && p.hash && p.salt);
}

export function isValidPinFormat(pin) {
  return PIN.pattern.test(String(pin));
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

async function derive(pin, saltBytes, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(pin)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
    key,
    256,
  );
  return toHex(bits);
}

export async function setPin(pin) {
  if (!isValidPinFormat(pin)) throw new Error('PIN muss aus 4 bis 6 Ziffern bestehen.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pin, salt, PIN.iterations);
  writeJson(KEY_PIN, { hash, salt: toHex(salt), iterations: PIN.iterations });
  storage.removeItem(KEY_PIN_STATE);
}

/** Restliche Sperrzeit in ms (0 = nicht gesperrt). */
export function pinLockRemaining(now = Date.now()) {
  const st = readJson(KEY_PIN_STATE, { attempts: 0, lockedUntil: 0 });
  return Math.max(0, (st.lockedUntil || 0) - now);
}

/**
 * Prüft die PIN.
 * @returns {Promise<{ok: boolean, lockedMs: number, attemptsLeft: number}>}
 */
export async function verifyPin(pin, now = Date.now()) {
  const locked = pinLockRemaining(now);
  if (locked > 0) return { ok: false, lockedMs: locked, attemptsLeft: 0 };
  const p = readJson(KEY_PIN, null);
  if (!p) return { ok: false, lockedMs: 0, attemptsLeft: PIN.maxAttempts };

  const hash = await derive(pin, fromHex(p.salt), p.iterations || PIN.iterations);
  if (hash === p.hash) {
    storage.removeItem(KEY_PIN_STATE);
    return { ok: true, lockedMs: 0, attemptsLeft: PIN.maxAttempts };
  }

  const st = readJson(KEY_PIN_STATE, { attempts: 0, lockedUntil: 0 });
  st.attempts = (st.attempts || 0) + 1;
  if (st.attempts >= PIN.maxAttempts) {
    st.attempts = 0;
    st.lockedUntil = now + PIN.lockMs;
    writeJson(KEY_PIN_STATE, st);
    return { ok: false, lockedMs: PIN.lockMs, attemptsLeft: 0 };
  }
  writeJson(KEY_PIN_STATE, st);
  return { ok: false, lockedMs: 0, attemptsLeft: PIN.maxAttempts - st.attempts };
}

// ---------- Diagnose & Flags ----------

/** Letzter technischer Fehler, nur für den Elternbereich. */
export function setLastError(info) {
  writeJson(KEY_LAST_ERROR, { ...info, at: new Date().toISOString() });
}

export function getLastError() {
  return readJson(KEY_LAST_ERROR, null);
}

/**
 * Modell, das tatsächlich angefragt wird. Automatisch: Text und Fotos über
 * openrouter/auto. Für Bilder gibt es bei OpenRouter keine automatische Auswahl,
 * dort gilt immer das eingetragene Bild-Modell.
 */
export function effectiveModel(kind, s = getSettings()) {
  if (s.autoModels && kind !== 'image') return AUTO_MODEL;
  return s.models[kind];
}

// ---------- Letzte Anfrage (Zeitmessung für die Diagnose) ----------

export function setLastRequest(info) {
  writeJson(KEY_LAST_REQUEST, { ...info, at: new Date().toISOString() });
}

export function getLastRequest() {
  return readJson(KEY_LAST_REQUEST, null);
}

// ---------- Bilder pro Tag ----------

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Heute schon gemalte Bilder (Zähler setzt sich um Mitternacht zurück). */
export function imagesUsedToday() {
  const c = readJson(KEY_IMAGE_COUNT, null);
  return c && c.date === today() ? Number(c.count) || 0 : 0;
}

export function countImage() {
  writeJson(KEY_IMAGE_COUNT, { date: today(), count: imagesUsedToday() + 1 });
}

/** Wie viele Bilder heute noch erlaubt sind. */
export function imagesLeftToday() {
  return Math.max(0, getSettings().limits.imagesPerDay - imagesUsedToday());
}

export function getFlag(name) {
  return Boolean(readJson(KEY_FLAGS, {})[name]);
}

export function setFlag(name, value = true) {
  const f = readJson(KEY_FLAGS, {});
  f[name] = Boolean(value);
  writeJson(KEY_FLAGS, f);
}

/** Löscht alle Einstellungen dieser App (nicht die Chats, siehe store.clearAll). */
export function clearSettings() {
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(APP.storagePrefix)) keys.push(k);
  }
  keys.forEach((k) => storage.removeItem(k));
}

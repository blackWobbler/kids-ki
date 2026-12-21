// Zentrale Konstanten und Standardwerte. Keine Logik, keine Seiteneffekte.

// All sites under blackwobbler.github.io share one origin and therefore one
// localStorage and IndexedDB. The staging copy (/kids-ki-next/) must never
// touch the production data, so it uses its own prefix and database.
const IS_STAGING = String(globalThis.location?.pathname || '').includes('/kids-ki-next');

export const APP = Object.freeze({
  name: 'Kinder-KI',
  storagePrefix: IS_STAGING ? 'kki-next.' : 'kki.',
  dbName: IS_STAGING ? 'kinder-ki-next' : 'kinder-ki',
  dbVersion: 1,
  apiBase: 'https://openrouter.ai/api/v1',
  settingsVersion: 2,
});

// Modell-Slugs. Welche Modelle tatsächlich erlaubt sind, steuert die
// Guardrail-Allowlist bei OpenRouter, nicht diese Datei.
// Manuelle Modelle. Mit dem Schalter „Modelle automatisch wählen“ nutzen Text
// und Fotos stattdessen AUTO_MODEL; diese Werte bleiben gespeichert.
export const AUTO_MODEL = 'openrouter/auto';
export const DEFAULT_MODELS = Object.freeze({
  // Im Live-Test schnell, sehr günstig, gute Antworten.
  chat: 'openai/gpt-6-luna',
  // auto wählte im Live-Test für Fotos ein billiges Modell mit Lesefehlern bei Handschrift.
  vision: 'openai/gpt-6.2-sol',
  // Über Azure. Live-Test: gleiche Qualität wie google/gemini-nano-banana-3 (3,9 Cent),
  // aber ca. 1–1,3 Cent pro Bild, und „Mach ihn rosa“ verändert die Vorlage sauber.
  image: 'microsoft/mai-image-2.7-flash',
  // Thinking levels of the assistant chat: Normal uses `chat`,
  // "Gründlich" uses `deep`, "Experte" uses `expert`.
  deep: 'openai/gpt-6.2-sol',
  expert: 'google/gemini-4-neon',
});

// Thinking levels in the assistant chat. `model` is the key in settings.models.
// `effort: null` keeps the existing logic ('none', retry with 'low').
export const THINKING = Object.freeze({
  normal: { label: 'Normal', model: 'chat', effort: null },
  deep: { label: 'Gründlich', model: 'deep', effort: 'medium' },
  expert: { label: 'Experte', model: 'expert', effort: 'high' },
});

// Levels for the language tiles (English, Norsk).
export const LANGUAGE_LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2']);
export const DEFAULT_LANGUAGE_LEVEL = 'B1';

export const DEFAULT_LIMITS = Object.freeze({
  contextMessages: 12, // so viele letzte Nachrichten gehen an die KI
  imageTurns: 2, // Fotos werden noch so viele Folgeanfragen mitgeschickt
  maxTokens: 1600, // maximale Antwortlänge (inkl. Puffer für Modelle, die kurz nachdenken)
  imagesPerDay: 10, // gemalte Bilder pro Kalendertag, 0 = Malen aus
});

export const IMAGE = Object.freeze({
  maxEdge: 1280,
  quality: 0.8,
  mime: 'image/jpeg',
  maxInputBytes: 25 * 1024 * 1024, // größere Dateien gar nicht erst laden
});

export const PIN = Object.freeze({
  pattern: /^\d{4,6}$/,
  maxAttempts: 5,
  lockMs: 60 * 1000,
  iterations: 100000, // PBKDF2-SHA-256
});

// Die Altersstufe ergibt sich aus dem Alter (bis maxAge -> kind, darüber teen).
// Sie wählt die Prompt-Bausteine age.* und paint.* sowie den App-Titel.
// adult is never derived from the age; parents choose it as profile type.
// theme: 'playful' (kids) or 'modern' (teens and adults).
export const AGE_GROUPS = Object.freeze({
  kind: { label: 'Kind', maxAge: 11, defaultAge: 10, title: 'Kinder-KI', theme: 'playful' },
  teen: { label: 'Jugendlich', maxAge: 99, defaultAge: 14, title: 'AI Assistant', theme: 'modern' },
  adult: { label: 'Erwachsen', maxAge: 150, defaultAge: 40, title: 'AI Assistant', theme: 'modern' },
});

// Profile type set by the parents. 'auto' follows the age (kind/teen).
export const PROFILE_TYPES = Object.freeze(['auto', 'kind', 'teen', 'adult']);

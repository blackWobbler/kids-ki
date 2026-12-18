// Zentrale Konstanten und Standardwerte. Keine Logik, keine Seiteneffekte.

export const APP = Object.freeze({
  name: 'Kinder-KI',
  storagePrefix: 'kki.',
  dbName: 'kinder-ki',
  dbVersion: 1,
  apiBase: 'https://openrouter.ai/api/v1',
  settingsVersion: 1,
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
});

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
export const AGE_GROUPS = Object.freeze({
  kind: { label: 'Kind', maxAge: 11, defaultAge: 10, title: 'Kinder-KI' },
  teen: { label: 'Jugendlich', maxAge: 99, defaultAge: 14, title: 'Jugend-KI' },
});

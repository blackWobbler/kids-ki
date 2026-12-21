// Modus-Registry. Ein neuer Modus = ein neuer Eintrag + ein Prompt in prompts.js.
//
// transport: 'chat'  -> /chat/completions (Streaming)
//            'image' -> /images (kein Streaming, ein Bild pro Nachricht)
// modelKey:  Schlüssel in settings.models, der für diesen Modus gilt.
//            Enthält eine Nachricht ein Foto, nutzt der Chat-Transport
//            automatisch settings.models.vision.

export const MODES = Object.freeze([
  // General chat for teens and adults: thinking levels, optional image button,
  // and (adult) a model picker. Uses the modern line icons only.
  Object.freeze({
    id: 'assistant',
    title: 'Assistent',
    description: 'Fragen, Schreiben, Erklären, Planen: einfach losschreiben.',
    icon: 'assets/icons/chat.svg',
    glyph: 'assistant',
    promptKey: 'mode.assistant',
    placeholder: 'Schreib eine Nachricht…',
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    thinking: true,
    imageButton: true,
    enabled: true,
  }),
  Object.freeze({
    id: 'homework',
    title: 'Hausaufgaben-Hilfe',
    description: 'Ich helfe dir, selbst auf die Lösung zu kommen.',
    icon: 'assets/icons/homework.svg',
    glyph: 'homework',
    promptKey: 'mode.homework',
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    enabled: true,
  }),
  Object.freeze({
    id: 'writing',
    title: 'Schreiben & Geschichten',
    description: 'Wir erfinden zusammen Geschichten und Gedichte.',
    icon: 'assets/icons/writing.svg',
    glyph: 'writing',
    promptKey: 'mode.writing',
    placeholder: 'Worüber wollen wir schreiben?',
    capabilities: Object.freeze({ textIn: true, imageIn: false, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    enabled: true,
  }),
  Object.freeze({
    id: 'chat',
    title: 'Fragen & Quatschen',
    description: 'Frag mich alles, was du wissen willst.',
    icon: 'assets/icons/chat.svg',
    glyph: 'chat',
    promptKey: 'mode.chat',
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    enabled: true,
  }),
  Object.freeze({
    id: 'english',
    title: 'English Chat',
    description: 'Let’s talk in English! Wir unterhalten uns nur auf Englisch.',
    icon: 'assets/icons/english.svg',
    glyph: 'english',
    promptKey: 'mode.english',
    placeholder: 'Write in English…',
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    // language: level and optional German translation, chosen by the user
    language: 'en',
    enabled: true,
  }),
  Object.freeze({
    id: 'paint',
    title: 'Bilder malen',
    description: 'Beschreib mir ein Bild, und ich male es.',
    icon: 'assets/icons/paint.svg',
    glyph: 'paint',
    promptKey: 'mode.paint',
    placeholder: 'Was soll ich malen?',
    // imageIn: eigene Zeichnung oder Foto als Vorlage
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: true }),
    transport: 'image',
    modelKey: 'image',
    enabled: true,
  }),
  Object.freeze({
    id: 'norsk',
    title: 'Norsk',
    description: 'La oss snakke norsk! Wir unterhalten uns auf Norwegisch (Bokmål).',
    icon: 'assets/icons/english.svg',
    glyph: 'norsk',
    promptKey: 'mode.norsk',
    placeholder: 'Skriv på norsk…',
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    language: 'no',
    enabled: true,
  }),
]);

// Tiles shown when the parents have not chosen any (per age group / type).
export const DEFAULT_TILES = Object.freeze({
  kind: Object.freeze(['homework', 'writing', 'chat', 'english', 'paint']),
  teen: Object.freeze(['assistant', 'english', 'norsk']),
  adult: Object.freeze(['assistant']),
});

export const DEFAULT_MODE_ID = 'homework';

export function getMode(id) {
  return MODES.find((m) => m.id === id) || null;
}

export function enabledModes() {
  return MODES.filter((m) => m.enabled);
}

/**
 * Tiles for the welcome screen, in the configured order.
 * settings.tiles.enabled null means: defaults for the age group.
 */
export function tilesFor(settings) {
  const group = settings.profile.ageGroup;
  const enabled = (settings.tiles && settings.tiles.enabled) || DEFAULT_TILES[group] || DEFAULT_TILES.kind;
  const order = (settings.tiles && settings.tiles.order) || MODES.map((m) => m.id);
  return order
    .filter((id) => enabled.includes(id))
    .map(getMode)
    .filter((m) => m && m.enabled)
    // Bilder pro Tag = 0 blendet Malen aus.
    .filter((m) => !(m.capabilities.imageOut && settings.limits.imagesPerDay === 0));
}

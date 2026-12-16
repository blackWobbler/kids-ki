// Modus-Registry. Ein neuer Modus = ein neuer Eintrag + ein Prompt in prompts.js.
//
// transport: 'chat'  -> /chat/completions (Streaming)
//            'image' -> /images (kein Streaming, ein Bild pro Nachricht)
// modelKey:  Schlüssel in settings.models, der für diesen Modus gilt.
//            Enthält eine Nachricht ein Foto, nutzt der Chat-Transport
//            automatisch settings.models.vision.

export const MODES = Object.freeze([
  Object.freeze({
    id: 'homework',
    title: 'Hausaufgaben-Hilfe',
    description: 'Ich helfe dir, selbst auf die Lösung zu kommen.',
    icon: 'assets/icons/homework.svg',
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
    promptKey: 'mode.english',
    placeholder: 'Write in English…',
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: false }),
    transport: 'chat',
    modelKey: 'chat',
    enabled: true,
  }),
  Object.freeze({
    id: 'paint',
    title: 'Bilder malen',
    description: 'Beschreib mir ein Bild, und ich male es.',
    icon: 'assets/icons/paint.svg',
    promptKey: 'mode.paint',
    placeholder: 'Was soll ich malen?',
    // imageIn: eigene Zeichnung oder Foto als Vorlage
    capabilities: Object.freeze({ textIn: true, imageIn: true, imageOut: true }),
    transport: 'image',
    modelKey: 'image',
    enabled: true,
  }),
]);

export const DEFAULT_MODE_ID = 'homework';

export function getMode(id) {
  return MODES.find((m) => m.id === id) || null;
}

export function enabledModes() {
  return MODES.filter((m) => m.enabled);
}

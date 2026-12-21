// Alle Texte, die das Kind sieht. Zur inhaltlichen Überarbeitung freigegeben.
// Die Schlüssel dürfen nicht umbenannt werden. Platzhalter: {name}
//
// TEXTS is the kids' version. MODERN_TEXTS overrides some of it for teens and
// adults (no "Mama oder Papa", less playful). Use texts() for the active one.

import { getSettings } from './settings.js';

export const TEXTS = Object.freeze({
  errors: {
    auth: 'Hier stimmt etwas mit der Einrichtung nicht. Sag bitte Mama oder Papa Bescheid.',
    budget: 'Das KI-Guthaben ist für diesen Zeitraum aufgebraucht. Sag bitte Mama oder Papa Bescheid.',
    credits: 'Das KI-Guthaben ist aufgebraucht. Sag bitte Mama oder Papa Bescheid.',
    busy: 'Die KI ist gerade sehr beschäftigt. Versuch es gleich nochmal.',
    unavailable: 'Die KI hat gerade einen Schluckauf. Versuch es gleich nochmal.',
    offline: 'Keine Internetverbindung. Prüf mal das WLAN.',
    blocked: 'Darauf kann ich leider nicht antworten. Frag mich gern etwas anderes.',
    tooLong: 'Das war zu viel auf einmal. Starte am besten einen neuen Chat.',
    image: 'Mit diesem Bild komme ich nicht klar. Versuch es mit einem anderen Foto.',
    notConfigured: 'Mama oder Papa müssen die App erst einrichten. Das geht über das Zahnrad oben rechts.',
    unknown: 'Da ist etwas schiefgelaufen. Versuch es nochmal.',
    imageBlocked: 'Dieses Bild kann ich leider nicht malen. Versuch eine andere Idee.',
    imageLimit: 'Für heute sind deine Bilder aufgebraucht. Morgen kannst du wieder malen.',
  },
  status: {
    aborted: '(abgebrochen)',
    truncated: '(Die Antwort war zu lang und wurde abgeschnitten. Schreib „weiter“, dann geht es weiter.)',
  },
  imageContextPlaceholder: '[Foto von vorhin]',
  paint: {
    costHint: 'Gut zu wissen: Ein Bild kostet viel mehr KI-Guthaben als eine Frage, ungefähr so viel wie 40 Fragen.',
    formatHint: 'Tipps: Schreib „im Querformat“ oder „im Hochformat“ dazu, wenn du ein bestimmtes Format willst. Mit „Dieses Bild ändern“ unter einem Bild malst du daran weiter.',
    edit: 'Dieses Bild ändern',
    editing: 'Wird geändert:',
    editRemove: 'Nicht ändern, neues Bild malen',
    placeholderEdit: 'Was soll ich an dem Bild ändern?',
    left: 'Heute kannst du noch {n} Bilder malen.',
    leftOne: 'Heute kannst du noch 1 Bild malen.',
    none: 'Für heute sind deine Bilder aufgebraucht.',
    painting: 'Ich male…',
    save: 'Bild speichern',
  },
  budget: {
    title: 'KI-Guthaben',
    value: 'noch {rest} von {limit}',
    valueNoLimit: '{used} verbraucht',
  },
  images: {
    notAnImage: 'Das ist leider kein Bild. Probier ein Foto (JPG oder PNG).',
    tooBig: 'Das Bild ist zu groß. Probier ein kleineres Foto.',
    unreadable: 'Das Bild lässt sich nicht öffnen. Probier ein anderes Foto.',
  },
});

// Same keys as TEXTS. Groups not listed here are taken from TEXTS unchanged.
export const MODERN_TEXTS = Object.freeze({
  ...TEXTS,
  errors: {
    ...TEXTS.errors,
    auth: 'Mit der Einrichtung stimmt etwas nicht (API-Key). Das lässt sich im Einstellungsbereich hinter dem Zahnrad prüfen.',
    budget: 'Das KI-Guthaben für diesen Zeitraum ist aufgebraucht.',
    credits: 'Das KI-Guthaben ist aufgebraucht.',
    unavailable: 'Der KI-Dienst ist gerade nicht erreichbar. Bitte gleich nochmal versuchen.',
    blocked: 'Darauf kann ich leider nicht antworten.',
    notConfigured: 'Die App ist noch nicht eingerichtet. Das geht über das Zahnrad oben rechts.',
    imageBlocked: 'Dieses Bild kann ich leider nicht erstellen. Versuch eine andere Beschreibung.',
    imageLimit: 'Das Tageslimit für Bilder ist erreicht. Morgen geht es wieder.',
  },
  paint: {
    ...TEXTS.paint,
    costHint: 'Ein Bild kostet ungefähr so viel wie 40 Textanfragen.',
    formatHint: 'Tipp: „im Querformat“ oder „im Hochformat“ dazuschreiben. Mit „Dieses Bild ändern“ unter einem Bild arbeitest du daran weiter.',
    editRemove: 'Nicht ändern, neues Bild erstellen',
    left: 'Heute noch {n} Bilder.',
    leftOne: 'Heute noch 1 Bild.',
    none: 'Das Tageslimit für Bilder ist erreicht.',
    painting: 'Bild wird erstellt…',
  },
});

/** Texts for an age group ('kind' | 'teen' | 'adult'). */
export function textsFor(ageGroup) {
  return ageGroup === 'kind' ? TEXTS : MODERN_TEXTS;
}

/** Texts for the current profile. */
export function texts() {
  try {
    return textsFor(getSettings().profile.ageGroup);
  } catch {
    return TEXTS;
  }
}

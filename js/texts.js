// Alle Texte, die das Kind sieht. Zur inhaltlichen Überarbeitung freigegeben.
// Die Schlüssel dürfen nicht umbenannt werden. Platzhalter: {name}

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
  },
  status: {
    aborted: '(abgebrochen)',
    truncated: '(Die Antwort war zu lang und wurde abgeschnitten. Schreib „weiter“, dann geht es weiter.)',
  },
  imageContextPlaceholder: '[Foto von vorhin]',
  images: {
    notAnImage: 'Das ist leider kein Bild. Probier ein Foto (JPG oder PNG).',
    tooBig: 'Das Bild ist zu groß. Probier ein kleineres Foto.',
    unreadable: 'Das Bild lässt sich nicht öffnen. Probier ein anderes Foto.',
  },
});

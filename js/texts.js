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

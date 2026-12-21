# Arbeitsweise für KI-Agenten in diesem Projekt

## Erst besprechen, dann umsetzen

- Wenn der Nutzer eine Frage stellt oder eine Idee zur Diskussion stellt („sollten wir …?“, „wie wäre es …?“, „was meinst du?“), zuerst antworten, Alternativen und Auswirkungen erklären und auf eine Entscheidung warten.
- Produkt-, UX- oder Verhaltensänderungen nicht ungefragt umsetzen, auch wenn die Umsetzung naheliegend erscheint.
- Erst implementieren, wenn der Nutzer ausdrücklich zustimmt (z. B. „mach das“, „setz das um“, „ja, bitte“).
- Reine Fehlerbehebungen und vom Nutzer klar beauftragte Änderungen dürfen direkt umgesetzt werden.

## Bilder ansehen (8-MB-Grenze)

- Bilder, die per `read_file` gelesen werden, landen als Base64-PNG im Chat (ein 1600×900-WebP wird ca. 1,5 MB groß). Ab 8 MB Gesamt-Input lehnt OpenRouter jede weitere Anfrage ab, und der Chat ist dauerhaft unbrauchbar.
- Niemals Bilddateien aus `assets/` (insbesondere `assets/seasons/originals/` und `assets/seasons/dark/`) oder große Screenshots direkt mit `read_file` öffnen.
- Für Maße, Format und Dateigröße `sips -g pixelWidth -g pixelHeight`, `file` oder `ls -l` verwenden.
- Zum Ansehen nur Vorschaubilder aus `scripts/thumb.sh` lesen (Ausgabe in `.thumbs/`, nicht in Git):
  - `scripts/thumb.sh <bild> …` erzeugt je Bild ein JPEG mit 512 px Breite (ca. 0,15 MB im Chat).
  - `scripts/thumb.sh --sheet <bild> …` erzeugt eine Übersicht aller Bilder in einem Bild (26 Motive ca. 1 MB im Chat).
- Höchstens etwa 3 Übersichten oder 20 Einzel-Vorschauen pro Chat. Screenshots aus Tests ebenfalls erst mit `scripts/thumb.sh` verkleinern.

## Vor dem Abschluss

- Tests ausführen: `node tests/run-headless.mjs` und `node tests/e2e.mjs` (dafür muss ein lokaler Server auf Port 8765 laufen).
- Bei Verhaltensänderungen `README.md`, `SPEC.md` und `PROJECT_LOG.md` aktualisieren.
- Committen und pushen nur nach ausdrücklichem OK des Nutzers.

## Testseite aktualisieren

- Die Testversion `https://blackwobbler.github.io/kids-ki-next/` (Remote `next`) liefert GitHub Pages vom Branch `main` aus, nicht von `next`. Lokal wird auf dem Branch `next` gearbeitet.
- Nach einem Commit auf `next` die Testseite mit `git push next next:main` aktualisieren (zusätzlich zu `git push next next`). Sonst bleibt sie auf dem alten Stand, und neue Dateien liefern 404.
- Die echte App (`https://blackwobbler.github.io/kids-ki/`, Remote `origin`, Branch `main`) nur nach ausdrücklichem OK des Nutzers anfassen.

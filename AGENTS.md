# Arbeitsweise für KI-Agenten in diesem Projekt

## Erst besprechen, dann umsetzen

- Wenn der Nutzer eine Frage stellt oder eine Idee zur Diskussion stellt („sollten wir …?“, „wie wäre es …?“, „was meinst du?“), zuerst antworten, Alternativen und Auswirkungen erklären und auf eine Entscheidung warten.
- Produkt-, UX- oder Verhaltensänderungen nicht ungefragt umsetzen, auch wenn die Umsetzung naheliegend erscheint.
- Erst implementieren, wenn der Nutzer ausdrücklich zustimmt (z. B. „mach das“, „setz das um“, „ja, bitte“).
- Reine Fehlerbehebungen und vom Nutzer klar beauftragte Änderungen dürfen direkt umgesetzt werden.

## Vor dem Abschluss

- Tests ausführen: `node tests/run-headless.mjs` und `node tests/e2e.mjs` (dafür muss ein lokaler Server auf Port 8765 laufen).
- Bei Verhaltensänderungen `README.md`, `SPEC.md` und `PROJECT_LOG.md` aktualisieren.
- Committen und pushen nur nach ausdrücklichem OK des Nutzers.

# Kinder-KI

Kindgerechte KI-Chat-App für Kinder von etwa 8 bis 15 Jahren, als günstige Alternative zu einem ChatGPT- oder Gemini-Abo. Abgerechnet wird nach Verbrauch über [OpenRouter](https://openrouter.ai), mit festem Monatsbudget pro Kind. Im Test kosteten Textfragen meist unter 0,1 Cent, ein gemaltes Bild etwa 1 Cent.

**App:** https://blackwobbler.github.io/kids-ki/

Die App ist eine reine Webseite ohne Server. Einstellungen, Key und Chats bleiben ausschließlich im Browser des Kindes. Der Betreiber dieser Seite sieht davon nichts.

## Was die App kann

- **Hausaufgaben-Hilfe:** erklärt Schritt für Schritt und fragt nach, statt nur die Lösung zu nennen. Auf Wunsch zeigt sie die Lösung mit Lösungsweg. Fotos von Arbeitsblättern gehen auch.
- **Schreiben & Geschichten:** erfindet gemeinsam mit dem Kind Geschichten, Abschnitt für Abschnitt.
- **Fragen & Quatschen:** Wissensfragen und Alltag.
- **English Chat:** unterhält sich nur auf Englisch, das Niveau passt zum Alter.
- **Bilder malen:** malt Bilder nach Beschreibung und kann sie auf Wunsch verändern („Dieses Bild ändern“). Mit Tageslimit, im Standard 10 Bilder pro Tag.
- Ton, Sprachniveau und Malstil richten sich nach dem Alter. Es gibt Sicherheitsregeln für alle Modi, und alle Anweisungen an die KI lassen sich im Elternbereich anpassen.
- Die Kinder sehen ihr Restguthaben in Dollar. Chats lassen sich anheften, umbenennen und als Datei sichern.

## Einrichtung

### 1. OpenRouter-Konto

1. Konto auf [openrouter.ai](https://openrouter.ai) anlegen.
2. **Guthaben aufladen.** OpenRouter funktioniert wie eine Prepaid-Karte: Ohne gekauftes Guthaben gehen keine Anfragen durch, auch wenn beim Key ein Limit eingetragen ist. Auf jede Aufladung kommen 19 % MwSt.
3. **Das Guthaben über 10 $ halten.** Liegt es im einstelligen Bereich, prüft OpenRouter bei jeder Anfrage zusätzlich und wird spürbar langsamer (im Test 8 statt gut 1 Sekunde). Hilfreich ist eine automatische Nachladung, etwa „unter 12 $ → 10 $ nachladen“. Sie gilt für das ganze Konto, also auch für andere Keys darauf.

### 2. Ein Key pro Kind

Unter **Keys** pro Kind einen API-Key anlegen. Den vollständigen Key zeigt OpenRouter nur einmal direkt nach dem Anlegen. Am besten gleich im Passwort-Manager speichern. In der Key-Liste steht danach nur eine Kurzform, die nicht funktioniert.

Beim Key ein **Monatslimit** eintragen, zum Beispiel 5 $. Das ist das Budget, das die Kinder in der App sehen.

### 3. Guardrail (Schutzregeln für den Key)

Unter **Guardrails** eine Regel anlegen und dem Key zuweisen:

- **Modus:** „Only allow the selection“.
- **Anbieter**, zum Beispiel: `google-vertex`, `amazon-bedrock`, `azure`. Das sind große Cloud-Anbieter mit klaren Datenschutzzusagen.
- **Modelle**: Diese fünf braucht die App in der Standard-Einstellung. Nimm jeweils den Eintrag ohne „Pro“, „(batch)“ oder andere Zusätze:

  | Anzeigename | Technischer Name | Wofür |
  | - | - | - |
  | GPT-6 Luna | `openai/gpt-6-luna` | Text-Chat (Standard) |
  | Claude Haiku 5.5 | `anthropic/claude-haiku-5.5` | Text, wenn „automatisch wählen“ an ist |
  | GPT-6.1 Terra | `openai/gpt-6.1-terra` | Text, wenn „automatisch wählen“ an ist |
  | GPT-6.2 Sol | `openai/gpt-6.2-sol` | Fotos von Arbeitsblättern |
  | MAI-Image-2.7 Flash | `microsoft/mai-image-2.7-flash` | Bilder malen |

- **Datenschutz:** Zero Data Retention (ZDR) einschalten und Training mit deinen Daten ausschließen.

### 4. Die App auf dem Rechner des Kindes

1. Die App-Adresse öffnen, am besten in einem eigenen macOS-Konto oder Browser-Profil des Kindes. Dann als Lesezeichen und im Dock ablegen (die Adresse aus der Adresszeile in den Dock ziehen).
2. Zahnrad oben rechts → **Eltern-PIN festlegen** (4 bis 6 Ziffern).
3. **Name oder Spitzname**, **Geburtsdatum** und **Key** eintragen → **„Verbindung testen“** → **Speichern**. Das Alter wird aus dem Geburtsdatum berechnet und wächst automatisch mit.

Alle Angaben und Chats bleiben im Browser auf diesem Gerät, die App hat keinen eigenen Server. Name und Alter stehen in den Anweisungen an die KI und gehen damit über OpenRouter an den KI-Anbieter. Wer den echten Vornamen nicht weitergeben möchte, trägt einen Spitznamen ein. Das Geburtsdatum verlässt das Gerät nicht. Ein entsprechender Hinweis steht oben im Elternbereich.

Bis 11 Jahre gelten Ton und Malstil für Kinder, ab 12 für Jugendliche. Jeder Browser hat seine eigenen Daten. Auf jedem Rechner muss die App also einzeln eingerichtet werden, und Chats wandern nicht zwischen Geräten.

## Sicherheit: was die PIN kann und was nicht

Die PIN schützt den Elternbereich vor versehentlichen Änderungen. Gegen ein technisch versiertes Kind hilft sie nicht, denn der Key lässt sich über die Entwicklerwerkzeuge des Browsers auslesen. **Die eigentliche Absicherung sind das Monatslimit und der Guardrail bei OpenRouter.** Sie gelten auch außerhalb der App.

Optional lassen sich in Firefox die Entwicklerwerkzeuge sperren. Auf macOS empfiehlt Mozilla dafür systemweite Einstellungen statt `policies.json` ([Doku](https://firefox-admin-docs.mozilla.org/guides/policies-configuration/)). Im Terminal eines Admin-Kontos:

```sh
sudo defaults write /Library/Preferences/org.mozilla.firefox EnterprisePoliciesEnabled -bool TRUE
sudo defaults write /Library/Preferences/org.mozilla.firefox DisableDeveloperTools -bool TRUE
```

Danach Firefox neu starten und `about:policies` öffnen: `DisableDeveloperTools` muss unter „Aktiv“ stehen. Die Sperre gilt für alle Konten auf dem Mac und bleibt auch nach Firefox-Updates bestehen. Rückgängig machst du sie mit `sudo defaults delete /Library/Preferences/org.mozilla.firefox <Name>`. Sie wirkt nur in Firefox, Safari und Chrome haben eigene Entwicklerwerkzeuge.

**Wichtig:** Löscht das Kind die Browserdaten, sind die Chats weg. Mit „Meine Chats sichern“ in der Seitenleiste lassen sie sich als Datei speichern.

## Wenn etwas nicht klappt

Im Elternbereich zeigt **„Diagnose: letzter Fehler“** die technische Meldung, und **„Diagnose: letzte Text-Anfrage (Zeiten)“** zeigt Modell und Wartezeit.

| Was das Kind sieht oder was passiert | Häufige Ursache |
| - | - |
| „Hier stimmt etwas mit der Einrichtung nicht“, Diagnose `401 User not found` | Key falsch kopiert oder veraltet. Neuen Key anlegen. |
| „Hier stimmt etwas mit der Einrichtung nicht“, andere Meldung | Ein Modell fehlt im Guardrail. Möglicherweise blockiert der Guardrail auch eine neuere Modellversion, weil er mit Datum speichert. |
| „Das KI-Guthaben ist aufgebraucht“, Diagnose `never purchased credits` | Auf dem Konto wurde noch kein Guthaben gekauft. |
| „Das KI-Guthaben ist für diesen Zeitraum aufgebraucht“ | Das Monatslimit des Keys ist erreicht. Es wird am Monatsanfang zurückgesetzt. |
| Antworten dauern mehrere Sekunden | Konto-Guthaben unter 10 $ (siehe oben), oder „Modelle automatisch wählen“ ist an. |
| Die Guthaben-Anzeige ändert sich nach einem Bild erst später | OpenRouter verbucht Bilder mit Verzögerung. Das ist normal. |

## Für Entwickler

Reines HTML, CSS und JavaScript (ES-Module), ohne Build-Step und ohne Bibliotheken. Die Spezifikation und alle Entscheidungen stehen in `SPEC.md`.

Lokal starten und testen:

```sh
python3 -m http.server 8765
# App:   http://localhost:8765
node tests/run-headless.mjs   # Kernmodule (headless Chrome)
node tests/e2e.mjs            # Oberfläche mit simulierter API
```

Selbst hosten: Repo forken, dann unter Settings → Pages den Branch `main` und den Ordner `/ (root)` wählen.

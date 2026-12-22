# Spezifikation: Kinder-KI (kindgerechte Web-App für OpenRouter)

Version 2 · Stand 16.12.2026

## 1. Ziel

Eine schlanke, kindgerechte Chat-App für Kinder von etwa 8 bis 15 Jahren, jeweils auf einem eigenen Rechner. Abrechnung nach Verbrauch über OpenRouter mit hartem Budget pro Kind. Kein eigenes Backend, kein Build-Step, keine Frameworks.

Nicht-Ziele (Version 1): Eltern-Einsicht in Chats, Synchronisation zwischen Geräten, Spracheingabe, Dark Mode.

## 2. Zielumgebung

- Hardware: auch ältere Macs, z. B. mit macOS 12 Monterey.
- Browser: Chrome (primär auf den Kinder-Macs, auch als installierte Web-App). Aktueller Firefox muss ebenfalls funktionieren.
- Erlaubt ist jedes HTML-, CSS- und JS-Feature, das in Chrome 150 und in aktuellem Firefox stabil läuft, inklusive ES-Module, `async/await`, CSS Custom Properties, `:has()`, Nesting.
- Kein experimentelles API, kein Feature hinter Flags.

## 3. Architektur und Hosting

- Rein statische Dateien, gehostet auf GitHub Pages (HTTPS, eigene Subdomain `<user>.github.io/<repo>`).
- Das Repo darf öffentlich sein. Es enthält niemals Keys, Prompts mit persönlichen Daten oder Chat-Inhalte.
- Alle Nutzerdaten liegen ausschließlich lokal im Browser des jeweiligen Kindes.
- Der Browser spricht direkt mit der OpenRouter-API (CORS).

Dateistruktur (Vorschlag, kleine Dateien erleichtern Review und Wartung):

```
index.html
css/app.css
js/app.js            Einstieg, Routing zwischen Ansichten
js/config.js         Defaults: Modelle, Limits
js/prompts.js        Standard-System-Prompts
js/texts.js          Texte für das Kind (Fehler, Hinweise)
js/modes.js          Modus-Registry (siehe 5.)
js/context.js        Verlauf -> API-Nachrichten (Kostenkontrolle)
js/chat-service.js   Ablauf einer Nachricht (speichern, streamen, Fehler)
js/api.js            OpenRouter-Client: Streaming, Fehler-Mapping
js/store.js          IndexedDB-Zugriff, Migrationen
js/settings.js       localStorage-Einstellungen, PIN-Hash
js/markdown.js       Eigener Mini-Renderer, erzeugt DOM-Knoten
js/images.js         Upload, Komprimierung, Blob-Handling
js/ui/sidebar.js
js/ui/chat.js
js/ui/composer.js
js/ui/parents.js
assets/icons/        SVG-Icons der Modi
tests/               Browser-Tests (index.html, run-headless.mjs)
```

Externe Bibliotheken: keine. Markdown wird von einem eigenen Renderer verarbeitet, der ausschließlich über `document.createElement` und `textContent` arbeitet. Es wird nie `innerHTML` mit Modell-Output verwendet. Damit ist XSS strukturell ausgeschlossen.

## 4. Sicherheitsmodell

Grundsatz: Die eigentliche Absicherung liegt bei OpenRouter, nicht in der App. Der API-Key ist im Browser technisch auslesbar.

Pflicht-Einrichtung bei OpenRouter (pro Kind ein eigener API-Key):

- Budget-Policy: z. B. 3 USD pro Monat oder 1 USD pro Woche, automatischer Reset.
- Model-Access-Policy: „Only Allow…" mit einer kuratierten Liste. Für das jüngere Kind strenger.
- Datenschutz: Training mit Daten ausschließen, Zero Data Retention wo verfügbar.
- `openrouter/auto` wählt nur aus den freigegebenen Modellen.

In der App:

- Eltern-PIN (4 bis 6 Ziffern) schützt vor versehentlichen Änderungen, nicht vor Angriffen. Speicherung als PBKDF2-SHA-256 mit Zufalls-Salt (`crypto.subtle`). Es gibt keine Standard-PIN: Beim ersten Öffnen des Elternbereichs wird eine PIN festgelegt.
- Nach 5 Fehleingaben 60 Sekunden Sperre.
- Härtung auf den Kinder-Macs: eigenes macOS-Konto ohne Admin-Rechte. In Chrome lassen sich die Entwicklerwerkzeuge ohne Geräteverwaltung (MDM) nicht systemweit sperren; deshalb sind Monatslimit und Guardrail die Absicherung.

## 5. Profil und Modi

### Profil (eine Installation = ein Kind)

Felder: Name oder Spitzname, Geburtsdatum. Name und Alter gehen über den System-Prompt (und beim Malen über den Wunsch) an die KI, das Geburtsdatum nie. Das Alter wird bei jedem Laden aus dem Geburtsdatum und dem heutigen Datum berechnet (bei älteren Installationen ohne Geburtsdatum bleibt das gespeicherte Alter als Rückfall). Die Altersstufe ergibt sich aus der Profil-Art (`profile.type`: `auto`, `kind`, `teen`, `adult`; Standard `auto`). Bei `auto` entscheidet das Alter (bis 11 `kind`, ab 12 `teen`); `adult` wird nie aus dem Alter abgeleitet. Die Altersstufe wählt die Prompt-Bausteine `age.*` und `paint.*`, den App-Titel (`kind`: „Kinder-KI“, sonst „AI Assistant“), das Design (`kind`: verspielt, sonst modern) und die Standard-Kacheln.

### Prompt-Aufbau

Jede Anfrage bekommt einen System-Prompt aus drei Teilen:

1. Basis-Prompt (für alle Modi): Sicherheitsregeln, Sprache Deutsch, altersgerechter Ton, bei heiklen Themen auf Eltern oder Vertrauenspersonen verweisen, keine persönlichen Daten erfragen. Für `adult` stattdessen `base.adult` (ohne Kinderschutz-Regeln).
2. Altersstufen-Baustein (`kind`, `teen` oder `adult`).
3. Modus-Prompt.
4. Nur Sprachkacheln (nicht für `kind`): `lang.level` mit `{level}` und `lang.translate.on` bzw. `lang.translate.off`.

Platzhalter: `{name}`, `{alter}`. Alle drei Teile sind im Elternbereich editierbar und einzeln auf Standard zurücksetzbar.

### Modus-Registry

Jeder Modus ist ein Objekt mit festen Feldern. Neue Modi entstehen ohne Umbau.

```js
{
  id: 'homework',
  title: 'Hausaufgaben-Hilfe',
  icon: 'assets/icons/homework.svg',
  promptKey: 'mode.homework',
  capabilities: { textIn: true, imageIn: true, imageOut: false },
  transport: 'chat',            // 'chat' | 'image'
  modelKey: 'chatModel',        // Verweis auf Einstellung
  enabled: true
}
```

Modi in Version 1:

| Modus | Verhalten | Foto-Upload |
| - | - | - |
| Hausaufgaben-Hilfe (Standard) | Sokratisch: fragt nach, gibt Tipps, erklärt Schritte, verrät die Endlösung erst nach eigenem Versuch | ja |
| Schreiben & Geschichten | Kreativer Schreibpartner, gibt Feedback statt fertiger Aufsätze für die Schule | nein |
| Fragen & Quatschen | Freundlicher Gesprächspartner für Wissen und Alltagsfragen | ja |
| English Chat | Antwortet ausschließlich auf Englisch (geht der Deutsch-Regel vor), Niveau nach Alter (10 J. ≈ A1/A2, 14 J. ≈ B1), höchstens eine freundliche Korrektur pro Antwort, kurze Antworten | ja |
| Bilder malen | Malt ein Bild pro Nachricht über `POST /api/v1/images` (Standard `microsoft/mai-image-2.7-flash` über Azure, ca. 1–1,3 Cent; Alternative `google/gemini-nano-banana-3` über Vertex, 3,9 Cent). Standard ist immer ein neues Bild. Unter jedem Bild „Dieses Bild ändern“: Der nächste Wunsch verändert genau dieses Bild (Teil `image_ref` in der Kind-Nachricht, Vorschau mit × im Eingabefeld). Eigene Fotos (Kamera-Knopf) gehen als Vorlage mit. Hinweis auf die Kosten in der Einleitung, Zähler „Heute kannst du noch n Bilder malen“, Knopf „Bild speichern“. Tageslimit (Standard 10, 0 blendet den Modus aus). Format: Wörter wie „Querformat“ (16:9), „Hochformat“ (3:4), „quadratisch“ (1:1) im Wunsch setzen `aspect_ratio`, sonst `auto` (nur MAI) bzw. Standard des Modells. MAI liefert fest 1024 px Kantenlänge; höhere Auflösung (z. B. zum Drucken) nur mit Nano Banana (teurer). Dem Wunsch vorangestellt werden `mode.paint` (Grundregeln: keine Gewalt, kein Blut, keine echten Personen verändern; genannter Stil wird übernommen) und `paint.kind` bzw. `paint.teen` (Standardstil und Grusel-Grenze je Altersstufe: Kinder fröhlich/Kinderbuch, nichts Gruseliges; Jugendliche nicht kindlich, leicht schaurige Fantasy erlaubt). Alle im Elternbereich editierbar. | ja (Vorlage) |
| Assistent (`assistant`) | Allgemeiner Chat für Jugendliche und Erwachsene. Denkstufen (siehe 8.), Knopf „Bild erstellen“ (schickt die Nachricht über den Malen-Weg, zählt zum Tageslimit). Ohne Knopf entsteht kein Bild; der Prompt weist auf den Knopf hin. Bei `adult` zusätzlich Modellwahl aus `adultModels` (nur bei „Normal“) | ja |
| Norsk (`norsk`) | Wie English Chat, aber Norwegisch (Bokmål) | ja |

Sprachkacheln (English Chat, Norsk) für `teen`/`adult`: Niveau A1, A2, B1, B2 (Standard B1) und deutsche Übersetzung (Standard aus) wählt der Nutzer selbst über dem Eingabefeld, ohne PIN. Gespeichert als Pref `lang.en` bzw. `lang.no`. Fehler werden freundlich nach der Antwort korrigiert. Für `kind` bleibt das Niveau nach Alter aus dem Modus-Prompt.

Kacheln: Im Elternbereich an/aus und Reihenfolge (`tiles.enabled`, `tiles.order`). `enabled: null` heißt Standard der Altersstufe (`kind`: homework, writing, chat, english, paint; `teen`: assistant, english, norsk; `adult`: assistant). Ist genau eine Kachel an, öffnet die App sie direkt ohne Startseite.

Der Modus wird beim Start eines Chats gewählt und ist pro Chat fest. Ein Moduswechsel startet einen neuen Chat.

## 6. Benutzeroberfläche

Allgemein:

- Hell, freundlich, ruhig. Grundschrift 18 px, Zeilenhöhe 1,5, Kontrast mindestens WCAG AA.
- Keine Modellnamen, Token oder Rohfehler im Kinderbereich. Ausnahme Kosten: Unten in der Seitenleiste steht „KI-Guthaben, noch x $ von y $“ (aus `GET /api/v1/key`, beim Start und nach jeder Antwort), damit die Kinder ein Gefühl für den Wert bekommen.
- Vollständig per Tastatur bedienbar, sichtbarer Fokus, `aria-label` an Icon-Buttons, `prefers-reduced-motion` respektieren.

Layout:

- Seitenleiste (einklappbar): „Neuer Chat", Chatliste (Titel = erster Satz, max. 40 Zeichen), Menüpunkt „Meine Chats sichern" (JSON-Export, nur für das Kind).
- Pro Chat ein „⋯“-Menü: Anheften/Lösen, Umbenennen (max. 40 Zeichen, wird danach nie automatisch überschrieben), Löschen mit Bestätigung. Angeheftete Chats stehen oben unter „Angeheftet“. Anheften und Umbenennen ändern die Reihenfolge nicht, nur neue Nachrichten.
- Hauptbereich leer: Begrüßung mit Namen und Modus-Kacheln.
- Hauptbereich Chat: Sprechblasen (Kind rechts, KI links), Kopieren-Button an KI-Antworten, Bilder als Vorschau.
- Eingabe: mehrzeilig, Enter sendet, Shift+Enter neue Zeile. Foto-Button und Drag-and-Drop nur in Modi mit `imageIn`. Senden wird während des Streamings zu Stopp.
- Kopfzeile: aktueller Modus, Zahnrad für den Elternbereich. Im modernen Design zusätzlich Sonne/Mond für hell/dunkel.

Design (`data-theme` an `<html>`): `playful` für `kind` (unverändert), `modern` für `teen`/`adult` (16 px, flache Karten, Linien-Icons, Titel „AI Assistant“). Im modernen Design folgt hell/dunkel dem System (`prefers-color-scheme`); der Schalter überschreibt das und speichert die Pref `colorScheme`. Entspricht die Wahl wieder dem System, wird die Pref gelöscht. `data-color-scheme` ist im modernen Design immer gesetzt (`light`/`dark`).

Jahreszeiten-Bild (`js/seasons.js`, `js/ui/season.js`): Ein kleines freigestelltes 3D-Motiv auf transparentem Quadrat (120×120 px) unten in der Seitenleiste über dem KI-Guthaben, auf der Startseite und im Chat. Nur in der Seitenleiste, weil es hinter den Kacheln der Startseite kaum zu sehen war und Erwachsene die Startseite nicht sehen. Die Chat-Liste darüber scrollt und überlappt das Bild nie (`flex: none` für das Bild). Unter 700 px Fensterhöhe sind Bild und Schalter ausgeblendet (`@media (max-height: 699px)`). Bilder: `assets/seasons/light/*.webp` und `assets/seasons/dark/*.webp` (gleiche Namen), je 512×512 WebP mit Alpha, etwa 20–50 KB; es wird nur das aktuelle geladen. `seasonImage(date, { dark: true })` wählt die Nachtvariante, `season.js` prüft `data-color-scheme` und lädt beim Umschalten neu (`applyTheme()` ruft `season.refresh()`). Das Bild ist ein `<img>` in `.season-side` (`alt=""`, `aria-hidden` am Container, `width`/`height` 120, `decoding="async"`, kein `loading="lazy"`), füllt die Box mit `object-fit: contain` und ist horizontal zentriert (`align-self: center`). Leichter Schatten per `filter: drop-shadow(0 6px 12px rgba(0, 0, 0, 0.12))`, im modernen dunklen Design `drop-shadow(0 8px 16px rgba(0, 0, 0, 0.45))`; kein Blend-Modus, keine Maske. Beim Hover zeigt der Container einen Tooltip mit dem deutschen Anlass (`title` aus `seasonLabel(key)`, Tabelle `SEASON_LABELS` in `js/seasons.js`, z. B. „Frohe Weihnachten!“, „4. Advent“, „Januar“). Fehlt eine Datei oder ist sie defekt, blendet das `error`-Event des Bildes den Container aus (kein kaputtes Bild-Symbol); ein späterer Refresh mit anderer URL versucht es erneut. Asset-Pipeline: rohe Gemini-JPEGs in `incoming/` (git-ignoriert) → `scripts/process-seasons.sh` (ordnet Dateien per Änderungszeitpunkt den Namen zu, `--dry-run`, `--from N`) → `scripts/cutout.swift` (macOS-Vision-Vordergrundmaske plus Hintergrund-Farbschlüssel, zentriertes Quadrat, 6 % Rand) → `cwebp -q 85 -alpha_q 100 -exact`. Auswahl nach lokalem Datum, geprüft bei jedem Ansichtswechsel. 26 Motive. Bei Überschneidung gewinnt der erste Treffer dieser Liste:

1. Silvester/Neujahr (31.12.–1.1.): `newyear`
2. Weihnachten (24.–26.12.): `christmas`
3. Geburtstag (Tag und Monat aus `profile.birthDate`; 29.2. zählt in Nicht-Schaltjahren am 28.2.): `birthday`
4. Einzelne Feiertage: Nikolaus (6.12.) `nikolaus`, St. Martin (8.–12.11.) `st-martin`, Halloween (25.–31.10.) `halloween`, Muttertag (2. Sonntag im Mai) `mothersday`, Syttende Mai (17.5.) `syttende-mai`
5. Advent: `advent-1` … `advent-4` jeweils vom Adventssonntag bis zum Samstag vor dem nächsten, der 4. bis 23.12. (1. Advent = Sonntag zwischen 27.11. und 3.12.). Fällt der 4. Advent auf den 24.12., erscheint `advent-4` nicht. 27.–30.12.: Monatsbild `12-december`
6. Karneval (Weiberfastnacht bis Aschermittwoch, Ostern −52 bis −46 Tage): `carneval`
7. Ostern (Ostersonntag −14 bis +7 Tage, Meeus/Jones/Butcher): `easter`
8. Sonst das Monatsbild `01-january` … `12-december`

Schalter „Bild ausblenden“ unten in der Seitenleiste, ohne PIN, Pref `seasonVisual` (nur `false` wird gespeichert; Standard an).

Erster Start ohne Einrichtung: freundlicher Hinweis „Mama oder Papa müssen die App erst einrichten" mit Zahnrad-Verweis.

## 7. Elternbereich (PIN)

- Ganz oben ein unauffälliger Datenschutz-Hinweis (Stil `hint-text`): Daten nur [ADDRESS] im Browser, kein eigener Server; Name und Alter gehen für altersgerechte und sichere Antworten an die KI, das Geburtsdatum nicht; Inhalte gehen über OpenRouter an den Anbieter (mit Guardrail: ZDR, kein Training).
- Profil: Name oder Spitzname, Geburtsdatum (daraus Alter), Profil-Art (Automatisch nach Alter, Kind, Jugendlich, Erwachsen).
- Kacheln: Liste mit Häkchen und Pfeilen nach oben/unten; mindestens eine Kachel muss an sein. Solange kein Häkchen geändert wurde, folgt die Liste dem Standard der Profil-Art.
- OpenRouter-Key: Passwortfeld mit Anzeigen-Schalter, Button „Verbindung testen" (zeigt verbleibendes Budget über den Key-Info-Endpunkt).
- Modelle:
  - Schalter „Modelle automatisch wählen“ (Default aus): an = Text und Fotos über `openrouter/auto`, aus = die Felder unten. Die Felder bleiben in beiden Fällen gespeichert. Bilder immer manuell (OpenRouter hat keine automatische Bildauswahl).
  - Chat-Modell (Default `openai/gpt-6-luna`)
  - Foto-Modell für Nachrichten mit Bild (Default `openai/gpt-6.2-sol`, im Live-Test zuverlässig bei Handschrift; `openrouter/auto` wählte ein zu schwaches Modell)
  - Bild-Modell für den Malen-Modus
  - Modell „Gründlich“ (Default `openai/gpt-6.2-sol`) und „Experte“ (Default `google/gemini-4-neon`)
  - Assistent: wählbare Modelle für Erwachsene (`adultModels`, ein Slug pro Zeile)
- Prompts: Basis, Altersstufen, Modi. Jeweils mit „Zurücksetzen".
- Limits: max. Antwortlänge (`max_tokens`), Kontextlänge (siehe 8.).
- PIN ändern.
- „Alle Daten löschen" (Chats und Einstellungen, doppelte Bestätigung).
- Diagnose: letzter technischer Fehler im Klartext (nur hier sichtbar).

Der Elternbereich zeigt keine Chat-Inhalte.

## 8. OpenRouter-Integration

- Endpunkt Text: `POST https://openrouter.ai/api/v1/chat/completions`
- Header: `Authorization: Bearer <key>`, `Content-Type: application/json`, `HTTP-Referer` (Seiten-URL), `X-OpenRouter-Title: Kinder-KI`, `X-OpenRouter-App-Visibility: hidden` (App erscheint nicht in öffentlichen Rankings). CORS-Preflight für alle Header geprüft.
- Streaming: `stream: true`, `fetch` + `ReadableStream`, SSE-Zeilen parsen, Kommentarzeilen (`:`) ignorieren, `[DONE]` beenden. Fehler können auch mitten im Stream als `data`-Event mit `error` kommen. Stopp über `AbortController`; Teilantwort bleibt erhalten und wird als „abgebrochen" markiert. Abbruch stoppt bei unterstützten Anbietern auch die Abrechnung.
- Text-Anfragen: `provider: { sort: 'latency' }` (Live-Test: Luna ohne Vorgabe 5,7–9,3 s, mit 1,7 s; Ursache vermutlich Standard-Routing über Anbieter, die das Modell für den Key nicht anbieten). `reasoning: { effort: 'none', exclude: true }` (Nachdenken aus). GPT-6 Luna/Terra denken sonst standardmäßig auf Stufe „medium“ und antworten auf einfache Fragen spürbar langsam. Nicht `low` verwenden: Bei Claude schaltet das Nachdenken erst ein, mit mindestens 1024 Tokens Budget (Live-Test: Geschichte abgeschnitten). Lehnt ein Modell 'none' ab (400, z. B. gpt-6.2-sol mit Pflicht-Nachdenken), einmal mit `low` wiederholen. Foto-Anfragen: Standard des Modells. Denkschritte werden nie angezeigt (nur `delta.content`).
- Denkstufen im Assistenten (pro Chat gespeichert als `chat.thinking`, neuer Chat = „Normal“): Normal = Chat-Modell mit der Logik oben; Gründlich = `models.deep` mit `effort: 'medium'`; Experte = `models.expert` mit `effort: 'high'`. Gründlich und Experte ohne Rückfall (Sol und Neon lehnen `none` ab) und nie über `openrouter/auto`. Ein von Erwachsenen gewähltes Modell (`chat.model`) gilt nur bei „Normal“, mit `none` und Rückfall `low`.
- Bilder im Input: Komprimierung per Canvas auf max. 1280 px, JPEG 0,8. Versand als `image_url` mit Data-URL.

Kostenkontrolle:

- Kontext: nur die letzten 12 Nachrichten (einstellbar) werden mitgeschickt.
- Bilder werden nur in der Nachricht mitgesendet, zu der sie gehören, und in den 2 darauffolgenden Anfragen. Danach ersetzt durch den Text „[Foto von vorhin]".
- `max_tokens` Default 1600 (Puffer für Modelle, die von sich aus kurz nachdenken).
- Chat-Titel ohne zusätzliche API-Anfrage.

Fehler-Mapping (kindgerechte Texte, technische Details nur in der Diagnose):

| Fall | Meldung an das Kind (Beispiel) |
| - | - |
| 401 Key ungültig, 404 Modell unbekannt | „Hier stimmt etwas mit der Einrichtung nicht. Sag bitte Mama oder Papa Bescheid." |
| 403 mit `metadata.limit_source` = Guardrail-/Key-Budget | „Das KI-Guthaben ist für diesen Zeitraum aufgebraucht. Sag bitte Mama oder Papa Bescheid." |
| 402 Kontoguthaben leer | „Das KI-Guthaben ist aufgebraucht. Sag bitte Mama oder Papa Bescheid." |
| 429 | „Die KI ist gerade sehr beschäftigt. Versuch es gleich nochmal." |
| 5xx / Modell nicht verfügbar | „Die KI hat gerade einen Schluckauf. Versuch es nochmal." |
| Offline | „Keine Internetverbindung." |
| 403 sonst (Moderation, Guardrail, Refusal, Modell nicht freigegeben) | „Darauf kann ich leider nicht antworten. Frag mich gern etwas anderes." |

## 9. Datenmodell

`localStorage` (Schlüssel mit Präfix `kki.`):

```
settingsVersion (2), profile {name, birthDate, age, type}, apiKey,
models {chat, vision, image, deep, expert}, autoModels, prompts {...}, limits {...},
tiles {enabled | null, order[]}, adultModels[],
pin {hash, salt}, firstRunDone, prefs {colorScheme, lang.en, lang.no, seasonVisual, ...}
```

IndexedDB `kinder-ki`, Version 1, mit Migrationsfunktion pro Version:

```
chats    { id, title, modeId, createdAt, updatedAt, pinned?, titleCustom?, thinking?, model? }
messages { id, chatId, role, parts[], status, createdAt }   Index: chatId
blobs    { id, mime, blob, createdAt }
```

Migration v1 → v2 beim Lesen der Einstellungen: `profile.type = 'auto'`, `tiles = { enabled: null, order: alle Modi }`; alle übrigen Daten bleiben. Ein bestehendes Kinderprofil sieht danach genau die fünf bisherigen Kacheln. Leere Einstellungen (Neuinstallation) bleiben leer.

Testversion (`/kids-ki-next/`): Präfix `kki-next.` und IndexedDB `kinder-ki-next`, weil alle github.io-Seiten eines Kontos denselben Origin teilen.

`parts` ist eine Liste typisierter Bausteine:

```js
{ type: 'text', text: '...' }
{ type: 'image_in', blobId: '...' }      // hochgeladenes Foto
{ type: 'image_out', blobId: '...' }     // gemaltes Bild
```

`status`: `done` | `streaming` | `aborted` | `error`.

Bilder pro Tag werden in `localStorage` (`kki.imageCount`, `{date, count}`) gezählt, nur erfolgreiche Bilder zählen. Bild-Anfragen werden nur bei Erfolg abgerechnet.

Hinweis: Löscht das Kind die Browserdaten, sind die Chats weg. Darauf in der App einmalig hinweisen und „Meine Chats sichern" anbieten.

## 10. Umsetzungsphasen

1. Grundgerüst: Dateistruktur, `settings.js`, `store.js` mit Migration, Erstlauf-Hinweis.
2. API: `api.js` mit Streaming, Abbruch, Fehler-Mapping. Testbar per Konsole.
3. Chat-UI: Seitenleiste, Modus-Kacheln, Verlauf, Markdown-Renderer, Composer.
4. Foto-Upload: Komprimierung, Speicherung, Kontextregeln.
5. Elternbereich: PIN, alle Einstellungen, Verbindungstest.
6. Feinschliff: Barrierefreiheit, Texte, Prompts, Test auf beiden iMacs in Firefox und Chrome.
7. Malen-Modus (vorgezogen, umgesetzt am 16.12.2026).

## 11. Akzeptanzkriterien Version 1

1. App lädt über die GitHub-Pages-URL in Firefox und Chrome 150 ohne Konsolenfehler.
2. Ohne Einrichtung erscheint der Eltern-Hinweis; ohne PIN sind Key, Modelle und Prompts weder sichtbar noch änderbar.
3. Antworten streamen sichtbar; Stopp bricht sofort ab und behält den Teiltext.
4. Markdown (fett, kursiv, Listen, Überschriften, Code, Links) wird korrekt und ohne `innerHTML` dargestellt.
5. Ein Foto eines Arbeitsblatts wird komprimiert gesendet und von der KI erkannt.
6. Im Hausaufgaben-Modus nennt die KI bei einer Rechenaufgabe nicht sofort das Ergebnis.
7. Chats und Fotos sind nach Neuladen und Browser-Neustart vorhanden.
8. Budget erreicht, falscher Key und offline zeigen jeweils die kindgerechte Meldung.
9. Ein neuer Modus lässt sich allein durch einen Eintrag in `modes.js` und einen Prompt ergänzen.

## 12. Einrichtung (für die README)

1. OpenRouter: Guthaben aufladen, zwei Keys anlegen, Budget-, Modell- und Datenschutz-Policies zuweisen.
2. GitHub: Repo anlegen, Dateien hochladen, Pages aktivieren.
3. Pro iMac: eigenes macOS-Konto ohne Admin-Rechte für das Kind. In Chrome die Seite als App installieren (Menü → „Cast, speichern und teilen“ → „Seite als App installieren“), alternativ URL als Lesezeichen und in den Dock ziehen.
4. App öffnen, Zahnrad, PIN setzen, Profil, Key, Verbindung testen.

## 13. Offene Prüfpunkte

Geklärt: Attribution-Header, Fehlercodes (Budget = 403 mit `limit_source`), Key-Info über `GET /api/v1/key` (`effective_budget`), CORS.

Geklärt im Live-Test (16.12.2026):

- Malen: `google/gemini-nano-banana-3` 3,9 Cent / 13 s, `microsoft/mai-image-2.7-flash` 1,05 Cent / 12 s bei vergleichbarer Qualität; Verändern mit Vorlage („Mach ihn rosa“) klappt bei MAI sauber (1,3 Cent). MAI ist Standard.
- OpenRouter ist Prepaid: Das Key-Limit ist nur eine Obergrenze, das Konto braucht gekauftes Guthaben (sonst 402 „never purchased credits“, bei Bildern sofort). Auf Guthabenkäufe kommen 19 % MwSt.
- Das Restguthaben in `GET /api/v1/key` aktualisiert sich bei Bildern mit Verzögerung (> 3 s).

- `openrouter/auto` wählt auch bei Fotos das billigste Modell (`openai/gpt-6-luna`), das Handschrift unzuverlässig liest. Foto-Modell fest auf `openai/gpt-6.2-sol` gestellt: alle Aufgaben korrekt gelesen, ca. 0,005 $ pro Foto-Frage.
- `reasoning: { effort: 'low' }` wirkt bei Claude als Einschalter mit mind. 1024 Tokens Budget. Ganz ohne Parameter denken GPT-6 Luna/Terra auf „medium“ (langsam). Lösung: `effort: 'none'` für Text.

Noch offen (nur mit echtem Key testbar):

- Wie meldet die Bild-API abgelehnte Wünsche genau? (Abbildung auf „Dieses Bild kann ich leider nicht malen“ ist geraten.)

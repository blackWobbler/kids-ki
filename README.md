# Kinder-KI

Kindgerechte Chat-App für OpenRouter. Rein statisch, kein Backend, kein Build-Step. Details: `SPEC.md`.

## 1. OpenRouter einrichten (pro Kind ein Key)

1. Guthaben aufladen (Prepaid; das Key-Limit allein reicht nicht, auf Käufe kommt MwSt.).
2. Pro Kind einen API-Key anlegen.
3. Unter Guardrails jedem Key zuweisen:
   - **Budget:** z. B. 3 $ pro Monat oder 1 $ pro Woche.
   - **Modell-Zugriff:** „Only Allow…“ mit einer kurzen Liste bekannter Anbieter. Mindestens ein Modell muss Bilder verstehen (für Fotos von Arbeitsblättern), und das Bild-Modell für den Malen-Modus muss erlaubt sein (Standard `microsoft/mai-image-2.7-flash` über Azure).
   - **Datenschutz:** Training ausschließen, Zero Data Retention wo möglich.

## 2. Lokal ausprobieren

```sh
python3 -m http.server 8765
```

Dann http://localhost:8765 öffnen, Zahnrad → PIN festlegen → Name und Key eintragen → „Verbindung testen“.

## 3. Veröffentlichen (GitHub Pages)

1. Repo anlegen und alle Dateien hochladen (ohne Keys, die gibt es im Code nicht).
2. Settings → Pages → Branch `main`, Ordner `/ (root)`.
3. Die URL `https://<name>.github.io/<repo>/` auf beiden iMacs öffnen.

Jeder Browser hat eigene Daten: Einstellungen und Chats bleiben auf dem jeweiligen Mac.

## 4. iMac des Kindes

- Eigenes macOS-Konto oder Firefox-Profil für das Kind.
- URL als Lesezeichen und im Dock (Adresse aus der Adresszeile in den Dock ziehen).
- Optional: Entwicklerwerkzeuge in Firefox sperren, damit der Key nicht so leicht ausgelesen wird. Auf macOS empfiehlt Mozilla dafür systemweite Einstellungen statt `policies.json` ([Doku](https://firefox-admin-docs.mozilla.org/guides/policies-configuration/)). Im Terminal eines Admin-Kontos:

```sh
sudo defaults write /Library/Preferences/org.mozilla.firefox EnterprisePoliciesEnabled -bool TRUE
sudo defaults write /Library/Preferences/org.mozilla.firefox DisableDeveloperTools -bool TRUE
```

  Danach Firefox neu starten und `about:policies` öffnen: `DisableDeveloperTools` muss unter „Aktiv“ stehen. Die Sperre gilt für alle Konten auf diesem Mac und übersteht Firefox-Updates. Rückgängig: dieselben Befehle mit `sudo defaults delete /Library/Preferences/org.mozilla.firefox <Name>`.

  Grenzen: Die Sperre wirkt nur in Firefox. Safari und Chrome haben eigene Entwicklerwerkzeuge (bei Bedarf über die Bildschirmzeit sperren), und ein Kind mit Admin-Rechten kann die Sperre aufheben. Der eigentliche Schutz bleibt das Budget bei OpenRouter.

## 5. Tests

```sh
python3 -m http.server 8765
node tests/run-headless.mjs   # Kernmodule
node tests/e2e.mjs            # Oberfläche mit simulierter API
```

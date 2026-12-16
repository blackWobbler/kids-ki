# Kinder-KI

Kindgerechte Chat-App für OpenRouter. Rein statisch, kein Backend, kein Build-Step. Details: `SPEC.md`.

## 1. OpenRouter einrichten (pro Kind ein Key)

1. Guthaben aufladen.
2. Pro Kind einen API-Key anlegen.
3. Unter Guardrails jedem Key zuweisen:
   - **Budget:** z. B. 3 $ pro Monat oder 1 $ pro Woche.
   - **Modell-Zugriff:** „Only Allow…“ mit einer kurzen Liste bekannter Anbieter. Mindestens ein Modell muss Bilder verstehen (für Fotos von Arbeitsblättern).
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
- Optional: Entwicklerwerkzeuge in Firefox sperren, damit der Key nicht ausgelesen wird. Datei `/Applications/Firefox.app/Contents/Resources/distribution/policies.json`:

```json
{ "policies": { "DisableDeveloperTools": true } }
```

## 5. Tests

```sh
python3 -m http.server 8765
node tests/run-headless.mjs   # Kernmodule
node tests/e2e.mjs            # Oberfläche mit simulierter API
```

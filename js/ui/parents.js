// Eltern-Bereich: PIN festlegen/prüfen, Einstellungen, Daten löschen.
// Zeigt bewusst keine Chat-Inhalte.

import { h, icon, setIcon } from './dom.js';
import { confirmDialog } from './dialogs.js';
import * as settings from '../settings.js';
import * as store from '../store.js';
import { getKeyInfo, ApiError } from '../api.js';
import { AGE_GROUPS, DEFAULT_MODELS, DEFAULT_LIMITS, AUTO_MODEL } from '../config.js';
import { MODES, DEFAULT_TILES, getMode } from '../modes.js';

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const PROMPT_LABELS = {
  base: 'Basis (gilt für alle Modi, enthält die Sicherheitsregeln)',
  'base.adult': 'Basis für Erwachsene (ersetzt die Basis, ohne Kinder-Regeln)',
  'age.kind': 'Altersstufe: Kind',
  'age.teen': 'Altersstufe: Jugendlich',
  'age.adult': 'Altersstufe: Erwachsen',
  'paint.kind': 'Malen: Stil und Grenzen für Kinder',
  'paint.teen': 'Malen: Stil und Grenzen für Jugendliche',
  'paint.adult': 'Bilder: Stil für Erwachsene',
  'lang.level': 'Sprach-Kacheln: Sprachniveau ({level} = A1 bis B2)',
  'lang.translate.on': 'Sprach-Kacheln: deutsche Übersetzung an',
  'lang.translate.off': 'Sprach-Kacheln: deutsche Übersetzung aus',
};

const TYPE_LABELS = { auto: 'Automatisch nach Alter', kind: 'Kind', teen: 'Jugendlich', adult: 'Erwachsen' };

export function createParents({ onChanged }) {
  const dlg = document.getElementById('parents-dialog');
  const body = document.getElementById('parents-body');
  const closeBtn = document.getElementById('parents-close');
  setIcon(closeBtn, 'close');

  closeBtn.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => {
    body.replaceChildren(); // sperrt wieder
    onChanged();
  });

  function open() {
    if (settings.isPinSet()) renderPinEntry();
    else renderCreatePin();
    const first = body.querySelector('input');
    if (first) first.autofocus = true; // showModal() fokussiert es direkt
    dlg.showModal();
    if (first) {
      first.focus();
      // Falls der Browser den Fokus beim Öffnen noch einmal verschiebt.
      requestAnimationFrame(() => {
        if (dlg.open && document.activeElement !== first && !first.disabled) first.focus();
      });
    }
  }

  // ---------- PIN ----------

  function pinInput(id, label, autocomplete) {
    return h(
      'div',
      { class: 'field' },
      h('label', { for: id }, label),
      h('input', {
        id,
        type: 'password',
        inputmode: 'numeric',
        pattern: '[0-9]{4,6}',
        maxlength: '6',
        minlength: '4',
        required: true,
        autocomplete,
        class: 'pin-input',
      }),
    );
  }

  function renderCreatePin() {
    const msg = h('p', { class: 'form-msg', role: 'alert' });
    const form = h(
      'form',
      { class: 'stack', novalidate: true },
      h('p', {}, 'Willkommen! Lege zuerst eine Eltern-PIN fest (4 bis 6 Ziffern).'),
      h('p', { class: 'muted' }, 'Die PIN schützt die Einstellungen vor versehentlichen Änderungen. Sie ist kein Schutz gegen gezielte Versuche, den API-Key auszulesen. Dafür sorgen Budget und Modell-Freigaben bei OpenRouter.'),
      pinInput('pin-new', 'Neue PIN', 'new-password'),
      pinInput('pin-new2', 'PIN wiederholen', 'new-password'),
      msg,
      h('div', { class: 'dialog-actions' }, h('button', { type: 'submit', class: 'btn btn-primary' }, 'PIN speichern')),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = form.querySelector('#pin-new').value;
      const b = form.querySelector('#pin-new2').value;
      if (!settings.isValidPinFormat(a)) return (msg.textContent = 'Bitte 4 bis 6 Ziffern eingeben.');
      if (a !== b) return (msg.textContent = 'Die beiden PINs stimmen nicht überein.');
      await settings.setPin(a);
      renderSettings();
    });
    body.replaceChildren(form);
  }

  function renderPinEntry() {
    const msg = h('p', { class: 'form-msg', role: 'alert' });
    const btn = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Öffnen');
    const form = h(
      'form',
      { class: 'stack', novalidate: true },
      pinInput('pin-check', 'Eltern-PIN', 'current-password'),
      msg,
      h('div', { class: 'dialog-actions' }, btn),
    );
    const input = form.querySelector('#pin-check');

    let timer = 0;
    const showLock = () => {
      const ms = settings.pinLockRemaining();
      if (ms <= 0) {
        clearInterval(timer);
        timer = 0;
        btn.disabled = false;
        input.disabled = false;
        msg.textContent = '';
        return;
      }
      btn.disabled = true;
      input.disabled = true;
      msg.textContent = `Zu viele Versuche. Bitte ${Math.ceil(ms / 1000)} Sekunden warten.`;
      if (!timer) timer = setInterval(showLock, 1000);
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await settings.verifyPin(input.value);
      input.value = '';
      if (r.ok) return renderSettings();
      if (r.lockedMs > 0) return showLock();
      msg.textContent = `Falsche PIN. Noch ${r.attemptsLeft} Versuche.`;
      input.focus();
    });
    body.replaceChildren(form);
    showLock();
  }

  // ---------- Einstellungen ----------

  function field(id, label, control, hint) {
    control.id = id;
    return h('div', { class: 'field' }, h('label', { for: id }, label), control, hint ? h('p', { class: 'hint-text' }, hint) : null);
  }

  function renderSettings() {
    const s = settings.getSettings();
    const status = h('p', { class: 'form-msg', role: 'status' });

    // Profil
    const name = h('input', { type: 'text', maxlength: '30', autocomplete: 'off', value: s.profile.name });
    const birth = h('input', { type: 'date', id: 'set-birth', value: s.profile.birthDate || '', max: todayIso() });
    const ageHint = h('p', { class: 'hint-text' });
    const type = h('select', {}, ...Object.entries(TYPE_LABELS).map(([v, l]) => h('option', { value: v }, l)));
    type.value = s.profile.type || 'auto';
    const groupNow = () => {
      if (type.value !== 'auto') return type.value;
      return settings.ageGroupFor(settings.ageFromBirthDate(birth.value) ?? s.profile.age);
    };
    const showAgeGroup = () => {
      const age = settings.ageFromBirthDate(birth.value);
      const g = AGE_GROUPS[groupNow()];
      const base =
        type.value === 'auto'
          ? `Ton und Malstil: ${g.label} (bis ${AGE_GROUPS.kind.maxAge} Jahre Kind, ab ${AGE_GROUPS.kind.maxAge + 1} Jugendlich).`
          : `Ton und Malstil: ${g.label} (fest eingestellt).`;
      if (age != null) ageHint.textContent = `Aktuell ${age} Jahre. ${base}`;
      else if (birth.value) ageHint.textContent = 'Bitte ein gültiges Geburtsdatum eingeben.';
      else ageHint.textContent = `Bisher: ${s.profile.age} Jahre. Geburtsdatum eintragen, dann wächst das Alter automatisch mit. ${base}`;
    };
    birth.addEventListener('input', () => {
      showAgeGroup();
      if (tilesDefault) renderTiles();
    });
    type.addEventListener('change', () => {
      showAgeGroup();
      if (tilesDefault) renderTiles();
    });

    // OpenRouter
    const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', value: s.apiKey, class: 'mono' });
    const eye = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Key anzeigen', 'aria-pressed': 'false' }, icon('eye', 20));
    eye.addEventListener('click', () => {
      const show = key.type === 'password';
      key.type = show ? 'text' : 'password';
      eye.setAttribute('aria-pressed', String(show));
      eye.setAttribute('aria-label', show ? 'Key verbergen' : 'Key anzeigen');
    });
    const keyResult = h('p', { class: 'form-msg', role: 'status' });
    const testBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, 'Verbindung testen');
    testBtn.addEventListener('click', async () => {
      if (!key.value.trim()) return (keyResult.textContent = 'Bitte zuerst einen Key eintragen.');
      testBtn.disabled = true;
      keyResult.textContent = 'Prüfe…';
      try {
        const info = await getKeyInfo(key.value.trim());
        keyResult.textContent = describeBudget(info);
      } catch (e) {
        keyResult.textContent = e instanceof ApiError ? `Fehler: ${e.detail || e.kind}` : String(e);
      } finally {
        testBtn.disabled = false;
      }
    });

    // Modelle
    const mChat = h('input', { type: 'text', class: 'mono', spellcheck: 'false', value: s.models.chat });
    const mVision = h('input', { type: 'text', class: 'mono', spellcheck: 'false', value: s.models.vision });
    const mImage = h('input', { type: 'text', class: 'mono', spellcheck: 'false', value: s.models.image });
    const mDeep = h('input', { type: 'text', class: 'mono', spellcheck: 'false', value: s.models.deep });
    const mExpert = h('input', { type: 'text', class: 'mono', spellcheck: 'false', value: s.models.expert });
    const adultModels = h('textarea', { rows: '4', class: 'mono', spellcheck: 'false' });
    adultModels.value = s.adultModels.join('\n');
    const autoSwitch = h('input', { type: 'checkbox', id: 'set-auto', checked: s.autoModels });
    const syncAuto = () => {
      mChat.disabled = autoSwitch.checked;
      mVision.disabled = autoSwitch.checked;
    };
    autoSwitch.addEventListener('change', syncAuto);
    syncAuto();

    // Kacheln (tiles): enabled set and order. tilesDefault: nothing chosen yet,
    // so the checkboxes follow the defaults of the current profile type.
    let tilesDefault = !s.tiles.enabled;
    const tileOrder = s.tiles.order.filter((id) => getMode(id) && getMode(id).enabled);
    let tileEnabled = new Set(s.tiles.enabled || DEFAULT_TILES[s.profile.ageGroup] || DEFAULT_TILES.kind);
    const tileList = h('ol', { class: 'tile-list', id: 'tile-list' });
    function renderTiles() {
      if (tilesDefault) tileEnabled = new Set(DEFAULT_TILES[groupNow()] || DEFAULT_TILES.kind);
      tileList.replaceChildren(
        ...tileOrder.map((id, i) => {
          const m = getMode(id);
          const cb = h('input', { type: 'checkbox', id: 'tile-' + id, checked: tileEnabled.has(id) });
          cb.addEventListener('change', () => {
            tilesDefault = false;
            if (cb.checked) tileEnabled.add(id);
            else tileEnabled.delete(id);
          });
          const move = (dir) => {
            const j = i + dir;
            if (j < 0 || j >= tileOrder.length) return;
            [tileOrder[i], tileOrder[j]] = [tileOrder[j], tileOrder[i]];
            renderTiles();
            updateDirty();
            const again = tileList.querySelector(`[data-tile="${id}"] .tile-${dir < 0 ? 'up' : 'down'}`);
            if (again && !again.disabled) again.focus();
          };
          return h(
            'li',
            { class: 'tile-item', dataset: { tile: id } },
            cb,
            h('label', { for: 'tile-' + id }, m.title),
            h('button', { type: 'button', class: 'icon-btn tile-up', 'aria-label': `${m.title} nach oben`, disabled: i === 0, onclick: () => move(-1) }, icon('up', 18)),
            h('button', { type: 'button', class: 'icon-btn tile-down', 'aria-label': `${m.title} nach unten`, disabled: i === tileOrder.length - 1, onclick: () => move(1) }, icon('down', 18)),
          );
        }),
      );
    }
    renderTiles();
    showAgeGroup();

    // Limits
    const lCtx = h('input', { type: 'number', min: '2', max: '50', value: String(s.limits.contextMessages) });
    const lImg = h('input', { type: 'number', min: '0', max: '10', value: String(s.limits.imageTurns) });
    const lTok = h('input', { type: 'number', min: '100', max: '8000', step: '100', value: String(s.limits.maxTokens) });
    const lPics = h('input', { type: 'number', min: '0', max: '100', value: String(s.limits.imagesPerDay) });

    // Prompts
    const modeKeys = MODES.filter((m) => m.enabled).map((m) => m.promptKey);
    const paintKeys = MODES.some((m) => m.enabled && m.capabilities.imageOut) ? ['paint.kind', 'paint.teen', 'paint.adult'] : [];
    const langKeys = MODES.some((m) => m.enabled && m.language) ? ['lang.level', 'lang.translate.on', 'lang.translate.off'] : [];
    const promptKeys = ['base', 'base.adult', 'age.kind', 'age.teen', 'age.adult', ...modeKeys, ...paintKeys, ...langKeys];
    const promptAreas = new Map();
    const promptBlocks = promptKeys.map((k) => {
      const mode = MODES.find((m) => m.promptKey === k);
      const label = PROMPT_LABELS[k] || (mode ? `Modus: ${mode.title}` : k);
      const ta = h('textarea', { rows: '8', spellcheck: 'true' });
      ta.value = settings.getPrompt(k);
      const badge = h('span', { class: 'badge', hidden: !settings.isPromptCustomized(k) }, 'angepasst');
      promptAreas.set(k, { ta, badge });
      const reset = h('button', { type: 'button', class: 'btn btn-small btn-ghost' }, 'Auf Standard zurücksetzen');
      reset.addEventListener('click', () => {
        settings.resetPrompt(k);
        ta.value = settings.getPrompt(k);
        badge.hidden = true;
        // Zurücksetzen speichert sofort, zählt also nicht als offene Änderung.
        saved.prompts[k] = ta.value;
        updateDirty();
      });
      return h('details', { class: 'prompt-block' }, h('summary', {}, label, ' ', badge), ta, h('div', { class: 'row-end' }, reset));
    });

    const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', disabled: true }, 'Speichern');

    // Speichern ist nur aktiv, wenn sich etwas gegenüber dem gespeicherten Stand geändert hat.
    const current = () => ({
      name: name.value, birth: birth.value, type: type.value, key: key.value,
      tiles: [tilesDefault ? null : [...tileEnabled].sort(), [...tileOrder]],
      models: [mChat.value, mVision.value, mImage.value, mDeep.value, mExpert.value, adultModels.value, autoSwitch.checked],
      limits: [lCtx.value, lImg.value, lTok.value, lPics.value],
      prompts: Object.fromEntries([...promptAreas].map(([k, { ta }]) => [k, ta.value])),
    });
    let saved = current();
    const isDirty = () => JSON.stringify(current()) !== JSON.stringify(saved);
    function updateDirty() {
      const dirty = isDirty();
      saveBtn.disabled = !dirty;
      if (dirty) status.textContent = 'Noch nicht gespeichert.';
      else if (status.textContent === 'Noch nicht gespeichert.') status.textContent = '';
    }

    const form = h(
      'form',
      { class: 'settings', novalidate: true },
      h('p', { class: 'hint-text privacy-note', id: 'privacy-note' },
        'Datenschutz: Alle Angaben auf dieser Seite und alle Chats werden nur in diesem Browser auf diesem Gerät gespeichert. Die App hat keinen eigenen Server. ',
        'Name und Alter stehen in den Anweisungen an die KI, damit sie das Kind ansprechen und Ton, Inhalte und Sicherheitsregeln ans Alter anpassen kann. Das Geburtsdatum verlässt das Gerät nicht, daraus wird nur das Alter berechnet. ',
        'Fragen, Fotos und Wünsche gehen über OpenRouter an den KI-Anbieter. Mit den empfohlenen Guardrail-Einstellungen bei OpenRouter werden sie dort nicht gespeichert und nicht zum Training verwendet.',
      ),
      h('fieldset', {}, h('legend', {}, 'Profil'),
        field('set-name', 'Name oder Spitzname', name),
        h('div', { class: 'field' }, h('label', { for: 'set-birth' }, 'Geburtsdatum'), birth, ageHint),
        field('set-type', 'Profil-Art', type, 'Kind: verspieltes Design, kindgerechte Regeln. Jugendlich und Erwachsen: modernes Design („AI Assistant“). Erwachsen: ohne Kinder-Sicherheitsregeln.'),
      ),
      h('fieldset', {}, h('legend', {}, 'OpenRouter'),
        h('div', { class: 'field' }, h('label', { for: 'set-key' }, 'API-Key'), h('div', { class: 'input-with-btn' }, key, eye)),
        h('div', { class: 'row' }, testBtn),
        keyResult,
        h('p', { class: 'hint-text' }, 'Wichtig: Budget, Modell-Freigaben und „kein Training“ stellst du bei OpenRouter unter Guardrails für diesen Key ein. Das ist die eigentliche Sicherung.'),
      ),
      h('fieldset', {}, h('legend', {}, 'Modelle'),
        h('div', { class: 'switch-row' },
          autoSwitch,
          h('label', { for: 'set-auto' }, 'Modelle automatisch wählen'),
        ),
        h('p', { class: 'hint-text switch-hint' }, `An: Text und Fotos nutzen ${AUTO_MODEL} (wählt aus den bei OpenRouter freigegebenen Modellen). Aus: Es gelten die Modelle unten. Sie bleiben in beiden Fällen gespeichert.`),
        field('set-mchat', 'Chat-Modell', mChat, `Standard: ${DEFAULT_MODELS.chat}`),
        field('set-mvision', 'Modell für Nachrichten mit Foto', mVision, `Standard: ${DEFAULT_MODELS.vision}. Muss Bilder verstehen können.`),
        field('set-mimage', 'Bild-Modell (Malen)', mImage, `Standard: ${DEFAULT_MODELS.image}. Gilt immer, auch bei automatischer Wahl: Für Bilder bietet OpenRouter keine automatische Auswahl.`),
        field('set-mdeep', 'Assistent: Modell für „Gründlich“', mDeep, `Standard: ${DEFAULT_MODELS.deep}. Denkt mit mittlerer Stufe nach. Gilt immer, auch bei automatischer Wahl.`),
        field('set-mexpert', 'Assistent: Modell für „Experte“', mExpert, `Standard: ${DEFAULT_MODELS.expert}. Denkt mit hoher Stufe nach (am teuersten).`),
        field('set-adultmodels', 'Assistent: wählbare Modelle (nur Profil Erwachsen)', adultModels, 'Ein Modell-Slug pro Zeile, z. B. anthropic/claude-haiku-5.5. Leer: keine Auswahl. Die Modelle müssen in der Guardrail-Allowlist bei OpenRouter freigegeben sein.'),
      ),
      h('fieldset', {}, h('legend', {}, 'Kacheln'),
        h('p', { class: 'hint-text' }, 'Welche Kacheln auf der Startseite erscheinen und in welcher Reihenfolge. Ist nur eine Kachel an, öffnet sie sich direkt. „Bilder malen“ erscheint nur, wenn Bilder pro Tag größer als 0 ist.'),
        tileList,
      ),
      h('fieldset', {}, h('legend', {}, 'Kosten-Bremsen'),
        h('div', { class: 'row' },
          field('set-lctx', 'Verlauf (Nachrichten)', lCtx, `Standard: ${DEFAULT_LIMITS.contextMessages}`),
          field('set-limg', 'Foto mitsenden (Runden)', lImg, `Standard: ${DEFAULT_LIMITS.imageTurns}`),
          field('set-ltok', 'Max. Antwortlänge (Tokens)', lTok, `Standard: ${DEFAULT_LIMITS.maxTokens}`),
        ),
        h('div', { class: 'row' },
          field('set-lpics', 'Bilder pro Tag', lPics, `Standard: ${DEFAULT_LIMITS.imagesPerDay}. 0 schaltet Malen ab. Ein Bild kostet ca. 1 Cent.`),
        ),
      ),
      h('fieldset', {}, h('legend', {}, 'Anweisungen an die KI'), h('p', { class: 'hint-text' }, 'Platzhalter: {name} und {alter}.'), ...promptBlocks),
      h('div', { class: 'dialog-actions sticky-actions' }, status, saveBtn),
    );
    key.id = 'set-key';
    form.addEventListener('input', updateDirty);
    form.addEventListener('change', updateDirty);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const nm = name.value.trim();
      if (!nm) {
        status.textContent = 'Bitte einen Namen oder Spitznamen eintragen.';
        name.focus();
        return;
      }
      if (birth.value) {
        const age = settings.ageFromBirthDate(birth.value);
        if (age == null || age > 99) {
          status.textContent = 'Bitte ein gültiges Geburtsdatum eingeben (nicht in der Zukunft).';
          birth.focus();
          return;
        }
      }
      if (!tilesDefault && !tileEnabled.size) {
        status.textContent = 'Bitte mindestens eine Kachel einschalten.';
        return;
      }
      settings.updateSettings({
        apiKey: key.value,
        profile: { name: nm, birthDate: birth.value, type: type.value },
        autoModels: autoSwitch.checked,
        models: {
          chat: mChat.value.trim() || DEFAULT_MODELS.chat,
          vision: mVision.value.trim() || DEFAULT_MODELS.vision,
          image: mImage.value.trim() || DEFAULT_MODELS.image,
          deep: mDeep.value.trim() || DEFAULT_MODELS.deep,
          expert: mExpert.value.trim() || DEFAULT_MODELS.expert,
        },
        tiles: { enabled: tilesDefault ? null : [...tileEnabled], order: [...tileOrder] },
        adultModels: adultModels.value.split('\n'),
        limits: { contextMessages: lCtx.value, imageTurns: lImg.value, maxTokens: lTok.value, imagesPerDay: lPics.value },
      });
      for (const [k, { ta, badge }] of promptAreas) {
        settings.setPrompt(k, ta.value);
        badge.hidden = !settings.isPromptCustomized(k);
      }
      saved = current();
      saveBtn.disabled = true;
      status.textContent = settings.isConfigured() ? '✓ Gespeichert.' : '✓ Gespeichert. Es fehlt noch der API-Key.';
    });

    body.replaceChildren(form, renderPinChange(), renderDiagnosis(), renderDanger());
  }

  function renderPinChange() {
    const msg = h('p', { class: 'form-msg', role: 'status' });
    const form = h(
      'form',
      { class: 'stack', novalidate: true },
      pinInput('pin-change', 'Neue PIN', 'new-password'),
      pinInput('pin-change2', 'Neue PIN wiederholen', 'new-password'),
      msg,
      h('div', { class: 'row-end' }, h('button', { type: 'submit', class: 'btn btn-ghost' }, 'PIN ändern')),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = form.querySelector('#pin-change').value;
      const b = form.querySelector('#pin-change2').value;
      if (!settings.isValidPinFormat(a)) return (msg.textContent = 'Bitte 4 bis 6 Ziffern eingeben.');
      if (a !== b) return (msg.textContent = 'Die beiden PINs stimmen nicht überein.');
      await settings.setPin(a);
      form.reset();
      msg.textContent = 'PIN geändert.';
    });
    return h('details', { class: 'section' }, h('summary', {}, 'PIN ändern'), form);
  }

  function renderDiagnosis() {
    const e = settings.getLastError();
    const text = e
      ? `${new Date(e.at).toLocaleString('de-DE')}\nArt: ${e.kind}\nStatus: ${e.status || '–'}\nModell: ${e.model || '–'}\n${e.detail || ''}`
      : 'Bisher keine Fehler.';
    const r = settings.getLastRequest();
    const sec = (ms) => (ms == null ? '–' : (ms / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' s');
    const reqText = r
      ? `${new Date(r.at).toLocaleString('de-DE')}\nAngefragt: ${r.requested}\nGeantwortet hat: ${r.used || '–'}\nVersuche: ${r.attempts}\nErster Text nach: ${sec(r.firstTokenMs)}\nFertig nach: ${sec(r.totalMs)}\nTokens Antwort: ${r.outputTokens ?? '–'} (davon Nachdenken: ${r.reasoningTokens ?? '–'})`
      : 'Noch keine Text-Anfrage.';
    return h('div', {},
      h('details', { class: 'section' }, h('summary', {}, 'Diagnose: letzter Fehler'), h('pre', { class: 'diag' }, text)),
      h('details', { class: 'section' }, h('summary', {}, 'Diagnose: letzte Text-Anfrage (Zeiten)'), h('pre', { class: 'diag' }, reqText)),
    );
  }

  function renderDanger() {
    const btn = h('button', { type: 'button', class: 'btn btn-danger' }, 'Alle Daten löschen');
    btn.addEventListener('click', async () => {
      if (!(await confirmDialog('Wirklich alle Chats, Fotos und Einstellungen auf diesem Computer löschen?', { ok: 'Weiter' }))) return;
      if (!(await confirmDialog('Letzte Frage: Das lässt sich nicht rückgängig machen. Jetzt löschen?', { ok: 'Endgültig löschen' }))) return;
      await store.clearAll();
      settings.clearSettings();
      location.reload();
    });
    return h(
      'details',
      { class: 'section section-danger' },
      h('summary', {}, 'Daten löschen'),
      h('p', {}, 'Löscht alle Chats, Fotos und Einstellungen in diesem Browser. Der Key bei OpenRouter bleibt bestehen.'),
      btn,
    );
  }

  return { open };
}

function describeBudget(info) {
  const usd = (v) => (typeof v === 'number' ? `${v.toFixed(2)} $` : '–');
  const per = { daily: 'pro Tag', weekly: 'pro Woche', monthly: 'pro Monat' }[info.resetInterval] || '';
  if (info.limitUsd == null) {
    return `Verbindung klappt. Achtung: Für diesen Key ist kein Budget gesetzt. Diesen Monat verbraucht: ${usd(info.usageMonthly)}.`;
  }
  const reset = info.resetsAt ? ` Zurückgesetzt am ${new Date(info.resetsAt).toLocaleDateString('de-DE')}.` : '';
  return `Verbindung klappt. Budget ${usd(info.limitUsd)} ${per}, noch übrig: ${usd(info.remainingUsd)}.${reset}`;
}

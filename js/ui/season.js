// Seasonal picture in the sidebar. Each user can switch it off (pref, no PIN).
// Default: on. Hidden by CSS in low windows so the chat list keeps its room.

import { getPref, setPref, getSettings } from '../settings.js';
import { seasonFor, seasonImage, seasonLabel } from '../seasons.js';

export function isSeasonVisualOn() {
  return getPref('seasonVisual', true) !== false;
}

export function createSeason() {
  const side = document.getElementById('season-side');
  const img = side.querySelector('img');
  const toggle = document.getElementById('season-toggle');
  let url = '';
  let failed = false;

  // A missing or broken file hides the picture instead of showing a broken icon.
  // A later refresh with a different URL resets the flag and tries again.
  img.addEventListener('error', () => {
    failed = true;
    side.hidden = true;
  });

  function render() {
    const on = isSeasonVisualOn();
    // The modern dark theme uses its own night variants.
    const dark = document.documentElement.dataset.colorScheme === 'dark';
    // Checked on every call, so a new month (or holiday) shows after the next view change.
    const date = new Date();
    const opts = { birthDate: getSettings().profile.birthDate, dark };
    const next = seasonImage(date, opts);
    if (on && next !== url) {
      url = next;
      failed = false;
      img.src = next;
      side.title = seasonLabel(seasonFor(date, opts));
    }
    side.hidden = !on || failed;
    toggle.textContent = on ? 'Bild ausblenden' : 'Jahreszeiten-Bild zeigen';
    toggle.setAttribute('aria-pressed', String(on));
  }

  toggle.addEventListener('click', () => {
    // Default is on, so "on" is stored as no value.
    setPref('seasonVisual', isSeasonVisualOn() ? false : null);
    render();
  });

  render();
  return { refresh: render };
}

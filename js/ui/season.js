// Seasonal picture in the sidebar. Each user can switch it off (pref, no PIN).
// Default: on. Hidden by CSS in low windows so the chat list keeps its room.

import { getPref, setPref, getSettings } from '../settings.js';
import { seasonImage } from '../seasons.js';

export function isSeasonVisualOn() {
  return getPref('seasonVisual', true) !== false;
}

export function createSeason() {
  const side = document.getElementById('season-side');
  const toggle = document.getElementById('season-toggle');
  let url = '';

  function render() {
    const on = isSeasonVisualOn();
    // The modern dark theme uses its own night variants (no CSS filter can make paper dark).
    const dark = document.documentElement.dataset.colorScheme === 'dark';
    // Checked on every call, so a new month (or holiday) shows after the next view change.
    const next = seasonImage(new Date(), { birthDate: getSettings().profile.birthDate, dark });
    if (on && next !== url) {
      url = next;
      side.style.backgroundImage = `url("${url}")`;
    }
    side.hidden = !on;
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

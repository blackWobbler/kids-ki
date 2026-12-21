// Baut aus gespeicherten Nachrichten die Anfrage an die KI.
// Hier sitzt die Kostenkontrolle: begrenzter Verlauf, Fotos nur kurz mitschicken.

import { texts } from './texts.js';

/** Ersetzt {name} und {alter}. */
export function fillPlaceholders(text, profile) {
  return String(text || '')
    .replace(/\{name\}/g, profile.name || 'du')
    .replace(/\{alter\}/g, String(profile.age || ''));
}

/**
 * System-Prompt = Basis + Altersstufe + Modus + extraLines (e.g. language level).
 * Adults get `base.adult` instead of the child-safety base.
 */
export function buildSystemPrompt({ getPrompt, profile, mode, extraLines = [] }) {
  const baseKey = profile.ageGroup === 'adult' ? 'base.adult' : 'base';
  return [getPrompt(baseKey), getPrompt('age.' + profile.ageGroup), getPrompt(mode.promptKey), ...extraLines]
    .map((t) => fillPlaceholders(t, profile).trim())
    .filter(Boolean)
    .join('\n\n');
}

function textOf(msg) {
  return msg.parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('\n')
    .trim();
}

/**
 * @param {object} o
 * @param {Array} o.messages     gespeicherte Nachrichten, chronologisch
 * @param {object} o.mode        Eintrag aus modes.js
 * @param {object} o.profile     { name, ageGroup, age }
 * @param {object} o.limits      { contextMessages, imageTurns }
 * @param {Function} o.getPrompt (key) => string
 * @param {Function} o.resolveImage async (blobId) => dataUrl | null
 * @param {string[]} [o.extraLines] appended to the system prompt
 * @returns {Promise<{messages: Array, hasImage: boolean}>}
 */
export async function buildRequestMessages({ messages, mode, profile, limits, getPrompt, resolveImage, extraLines = [] }) {
  // Nur verwertbare Nachrichten: fertige oder abgebrochene mit Inhalt.
  const usable = messages.filter(
    (m) =>
      (m.role === 'user' || m.role === 'assistant') &&
      (m.status === 'done' || m.status === 'aborted') &&
      m.parts.some((p) => (p.type === 'text' && p.text.trim()) || p.type === 'image_in'),
  );

  let recent = usable.slice(-limits.contextMessages);
  // Der Verlauf muss mit einer Nachricht des Kindes beginnen.
  while (recent.length && recent[0].role !== 'user') recent = recent.slice(1);

  // Abstand jeder Kind-Nachricht zur neuesten (0 = aktuelle Frage).
  const userIdx = recent.map((m, i) => (m.role === 'user' ? i : -1)).filter((i) => i >= 0);
  const turnsAgo = new Map(userIdx.map((i, k) => [i, userIdx.length - 1 - k]));

  const out = [{ role: 'system', content: buildSystemPrompt({ getPrompt, profile, mode, extraLines }) }];
  let hasImage = false;

  for (let i = 0; i < recent.length; i++) {
    const m = recent[i];
    if (m.role === 'assistant') {
      const t = textOf(m);
      if (t) out.push({ role: 'assistant', content: t });
      continue;
    }

    const sendImages = mode.capabilities.imageIn && turnsAgo.get(i) <= limits.imageTurns;
    const content = [];
    const text = textOf(m);
    if (text) content.push({ type: 'text', text });

    for (const p of m.parts) {
      if (p.type !== 'image_in') continue;
      const url = sendImages ? await resolveImage(p.blobId) : null;
      if (url) {
        content.push({ type: 'image_url', image_url: { url } });
        hasImage = true;
      } else {
        content.push({ type: 'text', text: texts().imageContextPlaceholder });
      }
    }

    // Reiner Text als String (kompatibel mit allen Modellen).
    if (content.every((c) => c.type === 'text')) {
      out.push({ role: 'user', content: content.map((c) => c.text).join('\n') });
    } else {
      out.push({ role: 'user', content });
    }
  }

  return { messages: out, hasImage };
}

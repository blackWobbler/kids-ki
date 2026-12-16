// Foto-Upload: prüfen, verkleinern, als JPEG komprimieren, für die API kodieren.

import { IMAGE } from './config.js';

const ACCEPT = /^image\/(jpeg|png|webp|gif|bmp|avif)$/i;

export const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif';

/**
 * Prüft eine Datei vor dem Laden.
 * @returns {null | 'notAnImage' | 'tooBig'} Schlüssel aus TEXTS.images
 */
export function validateFile(file) {
  if (!file || !ACCEPT.test(file.type || '')) return 'notAnImage';
  if (file.size > IMAGE.maxInputBytes) return 'tooBig';
  return null;
}

/** Bild-Dateien aus Drag-and-Drop oder Einfügen (DataTransfer). */
export function filesFromDataTransfer(dt) {
  if (!dt) return [];
  const files = [];
  if (dt.items && dt.items.length) {
    for (const it of dt.items) {
      if (it.kind === 'file') {
        const f = it.getAsFile();
        if (f && /^image\//.test(f.type)) files.push(f);
      }
    }
  } else if (dt.files) {
    for (const f of dt.files) if (/^image\//.test(f.type)) files.push(f);
  }
  return files;
}

/** Berechnet Zielgröße bei maximaler Kantenlänge (nie vergrößern). */
export function fitSize(w, h, maxEdge = IMAGE.maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

async function decode(blob) {
  // createImageBitmap berücksichtigt die EXIF-Ausrichtung (Handyfotos).
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* Fallback unten */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Verkleinert ein Bild auf max. IMAGE.maxEdge und kodiert es als JPEG.
 * @returns {Promise<{blob: Blob, width: number, height: number}>}
 * @throws Error mit .code = 'unreadable', wenn das Bild nicht dekodierbar ist (z. B. HEIC)
 */
export async function compressImage(blob, { maxEdge = IMAGE.maxEdge, quality = IMAGE.quality } = {}) {
  let img;
  try {
    img = await decode(blob);
  } catch {
    const e = new Error('Bild nicht lesbar');
    e.code = 'unreadable';
    throw e;
  }
  try {
    const { width, height } = fitSize(img.width, img.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // Transparenz (PNG) wird weiß statt schwarz
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, 0, 0, width, height);
    const out = await new Promise((resolve) => canvas.toBlob(resolve, IMAGE.mime, quality));
    if (!out) {
      const e = new Error('Kodierung fehlgeschlagen');
      e.code = 'unreadable';
      throw e;
    }
    return { blob: out, width, height };
  } finally {
    img.close();
  }
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

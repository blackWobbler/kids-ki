// Dialoge auf Basis von <dialog> (Fokus-Falle und Escape eingebaut).

const dlg = () => document.getElementById('confirm-dialog');

/**
 * @returns {Promise<boolean>} true bei Bestätigung
 */
export function confirmDialog(text, { ok = 'Ja', danger = true } = {}) {
  const d = dlg();
  const okBtn = document.getElementById('confirm-ok');
  const cancelBtn = document.getElementById('confirm-cancel');
  document.getElementById('confirm-text').textContent = text;
  okBtn.textContent = ok;
  okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');

  return new Promise((resolve) => {
    const done = (result) => {
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      d.removeEventListener('close', onClose);
      if (d.open) d.close();
      resolve(result);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onClose = () => done(false); // Escape
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    d.addEventListener('close', onClose);
    d.showModal();
    cancelBtn.focus();
  });
}

/**
 * Fragt einen kurzen Text ab (z. B. neuer Chat-Name).
 * @returns {Promise<string|null>} getrimmter Text, null bei Abbruch oder leer
 */
export function textDialog(label, { value = '', ok = 'Speichern', maxLength = 40 } = {}) {
  const d = document.getElementById('text-dialog');
  const form = document.getElementById('text-form');
  const input = document.getElementById('text-input');
  const cancelBtn = document.getElementById('text-cancel');
  document.getElementById('text-label').textContent = label;
  document.getElementById('text-ok').textContent = ok;
  input.maxLength = maxLength;
  input.value = value.slice(0, maxLength);

  return new Promise((resolve) => {
    const done = (result) => {
      form.removeEventListener('submit', onSubmit);
      cancelBtn.removeEventListener('click', onCancel);
      d.removeEventListener('close', onClose);
      if (d.open) d.close();
      resolve(result);
    };
    const onSubmit = (e) => {
      e.preventDefault();
      done(input.value.replace(/\s+/g, ' ').trim() || null);
    };
    const onCancel = () => done(null);
    const onClose = () => done(null); // Escape
    form.addEventListener('submit', onSubmit);
    cancelBtn.addEventListener('click', onCancel);
    d.addEventListener('close', onClose);
    d.showModal();
    input.focus();
    input.select();
  });
}

// Bestätigungsdialog auf Basis von <dialog> (Fokus-Falle und Escape eingebaut).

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

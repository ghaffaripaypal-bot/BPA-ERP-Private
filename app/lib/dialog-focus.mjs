/** Trap keyboard focus in the active dialog and restore its trigger on close. */
export function containDialogFocus(dialog) {
  if (!dialog) return () => {};
  const previous = document.activeElement;
  const focusable = () => [...dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
    .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
  const focusFirst = () => (focusable()[0] || dialog).focus();
  const keydown = event => {
    if (event.key !== 'Tab') return;
    const elements = focusable();
    if (!elements.length) { event.preventDefault(); dialog.focus(); return; }
    const first = elements[0], last = elements[elements.length - 1];
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
  };
  const focusin = event => { if (!dialog.contains(event.target)) focusFirst(); };
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('focusin', focusin, true);
  return () => {
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('focusin', focusin, true);
    if (previous?.isConnected && typeof previous.focus === 'function') previous.focus();
  };
}

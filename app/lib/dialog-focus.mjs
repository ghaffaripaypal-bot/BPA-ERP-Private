/** Trap keyboard focus in the active dialog and restore its trigger on close. */
export function containDialogFocus(dialog) {
  if (!dialog) return () => {};
  const previous = document.activeElement;
  const background = [];
  // A modal is nested in the page tree, so inert only its siblings at each
  // ancestor level. The dialog and its ancestors must stay interactive.
  for (let node = dialog; node?.parentElement; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling !== node && !sibling.inert) {
        sibling.inert = true;
        background.push(sibling);
      }
    }
    if (node.parentElement === document.body) break;
  }
  const focusable = () => [...dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
    .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
  const focusFirst = () => (focusable()[0] || dialog).focus();
  // Nested decisions own focus until closed; a parent drawer must not pull it back.
  const inactive = () => dialog.closest('[inert]') || [...dialog.querySelectorAll('[aria-modal="true"]')].some(node => !node.closest('[inert]'));
  const keydown = event => {
    if (event.key !== 'Tab' || inactive()) return;
    const elements = focusable();
    if (!elements.length) { event.preventDefault(); dialog.focus(); return; }
    const first = elements[0], last = elements[elements.length - 1];
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
  };
  const focusin = event => { if (!inactive() && !dialog.contains(event.target)) focusFirst(); };
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('focusin', focusin, true);
  return () => {
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('focusin', focusin, true);
    for (const sibling of background) sibling.inert = false;
    if (previous?.isConnected && typeof previous.focus === 'function') previous.focus();
  };
}

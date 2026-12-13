/** A timed welcome or install prompt must yield to a dialog or dock interaction. */
export function canShowArrivalPrompt() {
  return !document.querySelector(
    'dialog[open], [aria-modal="true"], [role="dialog"], .sidebar-shell :is(button, a):is(:hover, :focus, [aria-busy="true"])'
  );
}

/** A timed welcome or install prompt yields to the page's own arrival prompt,
 * even if the listener dismissed it before the timer fired. */
export function canShowArrivalPrompt() {
  return !document.querySelector(
    '[data-arrival-prompt], dialog[open], [aria-modal="true"], [role="dialog"], .sidebar-shell :is(button, a):is(:hover, :focus, [aria-busy="true"])'
  );
}

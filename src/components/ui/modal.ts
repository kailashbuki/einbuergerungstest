/**
 * True while a modal dialog is open, or when `target` is inside one. Window-level
 * shortcuts (the question card's number keys and Enter) must not reach past a
 * dialog to the page behind it, and nothing may pull focus out of one.
 */
export function modalIsOpen(target: EventTarget | null = null): boolean {
  if (target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
    return true;
  }
  return typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]') !== null;
}

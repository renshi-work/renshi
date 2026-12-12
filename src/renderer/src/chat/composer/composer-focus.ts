/** What a press on the composer card must leave alone: its controls, the editors, the queue's rows (one may be in edit). */
const CONTROLS = [
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  'label',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="listitem"]',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])'
].join(', ')

/** The little of `Element` this needs, so the rule runs in plain Node tests. */
export interface FocusTarget<T> {
  closest(selectors: string): T | null
  contains(other: T): boolean
}

/**
 * Whether a press on `target`, inside the composer card `card`, puts the caret in the message box: anywhere on the
 * card (its padding, the toolbar's empty space, the space around the text line) but on a control.
 */
export function focusesComposer<T extends FocusTarget<T>>(target: T, card: T): boolean {
  // React bubbles a press in a picker's portalled popup up to the card: that popup is not the card.
  if (!card.contains(target)) return false
  const control = target.closest(CONTROLS)
  // A focusable element around the card (or the card itself) is not one of its controls.
  return !control || control === card || !card.contains(control)
}

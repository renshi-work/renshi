/** What `IconOnlyTooltip` reads from its button when the tooltip is about to open. */
export interface IconOnlyButtonState {
  /** Its label and chevron are hidden, so nothing on screen names it. */
  iconOnly: boolean
  /** Its menu is open: a click sooner than the tooltip would otherwise leave it behind the menu. */
  menuOpen: boolean
  hovered: boolean
  focusVisible: boolean
  /** The last input came from a mouse or trackpad (`<html data-pointer>`, lib/input-modality.ts). */
  pointer: boolean
}

/**
 * Whether an icon-only button's tooltip opens: on hover, or on a focus from the keyboard. A menu closed with the mouse
 * also gives the focus back to its button: no tooltip then, as there is no focus ring.
 */
export function opensIconOnlyTooltip({ iconOnly, menuOpen, hovered, focusVisible, pointer }: IconOnlyButtonState): boolean {
  return iconOnly && !menuOpen && (hovered || (focusVisible && !pointer))
}

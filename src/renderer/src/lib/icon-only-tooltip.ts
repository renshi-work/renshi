/** What `IconOnlyTooltip` reads from its button when the tooltip is about to open. */
export interface IconOnlyButtonState {
  /** Nothing on screen names it: its label is hidden, or cut down to nothing readable (`labelReadable`). */
  iconOnly: boolean
  /** Its menu is open: a click sooner than the tooltip would otherwise leave it behind the menu. */
  menuOpen: boolean
  hovered: boolean
  focusVisible: boolean
  /** The last input came from a mouse or trackpad (`<html data-pointer>`, lib/input-modality.ts). */
  pointer: boolean
}

/** Under this many pixels a cut label is an ellipsis and a letter or two at most. */
const READABLE_WIDTH = 24

/** Whether a label drawn `width` pixels wide, whose whole text takes `fullWidth`, still says something. */
export function labelReadable({ width, fullWidth }: { width: number; fullWidth: number }): boolean {
  return width > 0 && (width >= fullWidth || width >= READABLE_WIDTH)
}

/**
 * Whether an icon-only button's tooltip opens: on hover, or on a focus from the keyboard. A menu closed with the mouse
 * also gives the focus back to its button: no tooltip then, as there is no focus ring.
 */
export function opensIconOnlyTooltip({ iconOnly, menuOpen, hovered, focusVisible, pointer }: IconOnlyButtonState): boolean {
  return iconOnly && !menuOpen && (hovered || (focusVisible && !pointer))
}

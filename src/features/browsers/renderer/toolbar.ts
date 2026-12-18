/**
 * Where the browser panel's controls go, pure: they move between the row of pages, the toolbar and its ⋯ as pages open
 * and close, the panel gets narrow and full screen begins or ends. `BrowserPanel` draws them.
 */

/** Below this panel width (px) the toolbar keeps only what needs a button of its own; the rest is in ⋯. */
const COMPACT_WIDTH = 640

/**
 * Below this panel width (px) the puzzle folds into ⋯ too, as its "Extensions" submenu: with it the toolbar would push ⋯
 * out of the panel near the workspace's least width (420 px).
 */
const PUZZLE_WIDTH = 480

/** Whether the panel is narrow; 0 is a width not measured yet. */
export const isCompact = (width: number): boolean => width > 0 && width < COMPACT_WIDTH

/** Whether the panel is too narrow for the puzzle; 0 is a width not measured yet. */
export const isNarrowest = (width: number): boolean => width > 0 && width < PUZZLE_WIDTH

export interface ToolbarPlaces {
  /** The row of pages shows, New tab after the last one; without it New tab is in the toolbar. */
  row: boolean
  /** Full screen is in the toolbar (in full screen, Exit is at the row's end). */
  fullScreen: boolean
  /** Comment is in the toolbar: also in a narrow panel while picking, so it is seen and can be stopped. */
  comment: boolean
  viewport: boolean
  /** Screenshot is in the toolbar: in a narrow panel it makes room while a pick or a recording turns it off. */
  screenshot: boolean
  /** The address keeps its least width: in a narrow panel Stop, its time and its chat come first. */
  addressFloor: boolean
  /** The pinned extensions' icons are in the toolbar; in a narrow panel they fold into the puzzle (its menu lists them all). */
  pinned: boolean
  /** The puzzle is in the toolbar; in the narrowest panel it folds into ⋯ ("Extensions", the same menu). */
  puzzle: boolean
  /** "Add as a view" is at the address bar's end (it is always in ⋯ too): not in a narrow panel while recording. */
  siteView: boolean
}

export function toolbarPlaces({
  pages,
  compact,
  narrowest = false,
  fullScreen,
  picking,
  recording
}: {
  pages: number
  compact: boolean
  /** Below the puzzle's width (`isNarrowest`). */
  narrowest?: boolean
  fullScreen: boolean
  picking: boolean
  recording: boolean
}): ToolbarPlaces {
  return {
    row: fullScreen || pages > 1,
    fullScreen: !fullScreen && !compact,
    comment: !compact || picking,
    viewport: !compact,
    screenshot: !compact || !(picking || recording),
    addressFloor: !compact || !recording,
    siteView: !compact || !recording,
    pinned: !compact,
    puzzle: !narrowest
  }
}

/**
 * A control that can go away while it has the focus, as its element says it (`data-focus-part`). `tab`: a page's, or its
 * ×; `extension`: a pinned extension's icon (unpinned, turned off, folded into the puzzle).
 */
export type FocusPart = 'tab' | 'new-tab' | 'full-screen' | 'comment' | 'viewport' | 'site-view' | 'extension' | 'puzzle' | 'more'

const HEIRS: Record<FocusPart, readonly FocusPart[]> = {
  tab: ['tab', 'new-tab'],
  'new-tab': ['new-tab'],
  'full-screen': ['full-screen', 'more'],
  comment: ['comment', 'more'],
  viewport: ['viewport', 'more'],
  'site-view': ['site-view', 'more'],
  extension: ['extension', 'puzzle', 'more'],
  puzzle: ['puzzle', 'more'],
  more: ['more']
}

/** Who takes the focus of a control that went away: the same one in its new place, else the one standing in for it. */
export function focusHeir(lost: FocusPart, present: (part: FocusPart) => boolean): FocusPart | undefined {
  return HEIRS[lost].find(present)
}

/** The app sidebar's width in px: what a drag or a key can reach, where it starts, and an arrow key's step. */
export const SIDEBAR_WIDTH = { min: 200, default: 256, max: 400, step: 16 } as const

/** A width rounded to a whole px and kept between 200 and 400. */
export function clampSidebarWidth(px: number): number {
  return Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, Math.round(px)))
}

/** A saved width, clamped; 256 when there is none or it is not a number. */
export function parseSidebarWidth(raw: string | null): number {
  const value = raw === null || raw.trim() === '' ? NaN : Number(raw)
  return Number.isFinite(value) ? clampSidebarWidth(value) : SIDEBAR_WIDTH.default
}

/** The modifier keys of a key press; any held one leaves the press to the app's shortcuts. */
export interface KeyModifiers {
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

/**
 * What a key on the sidebar's edge does to `width`: ← and → by 16 px, Home the narrowest, End the widest, Enter back
 * to the default ('reset'); undefined for any other key, or with a modifier held (⌘← / ⌘→ still switch chats).
 */
export function keyedSidebarWidth(key: string, width: number, mods: KeyModifiers = {}): number | 'reset' | undefined {
  if (mods.metaKey || mods.ctrlKey || mods.altKey || mods.shiftKey) return undefined
  switch (key) {
    case 'ArrowLeft':
      return clampSidebarWidth(width - SIDEBAR_WIDTH.step)
    case 'ArrowRight':
      return clampSidebarWidth(width + SIDEBAR_WIDTH.step)
    case 'Home':
      return SIDEBAR_WIDTH.min
    case 'End':
      return SIDEBAR_WIDTH.max
    case 'Enter':
      return 'reset'
    default:
      return undefined
  }
}

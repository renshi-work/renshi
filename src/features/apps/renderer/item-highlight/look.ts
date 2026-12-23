import { formatOklch, hexToOklch } from '@/lib/color'
import { HEX_COLOR, ITEM_HIGHLIGHT_COLORS, ITEM_HIGHLIGHT_STYLES, type ItemHighlightColor, type ItemHighlightStyle } from '../../shared'
import type { PreviewLook } from '../../shared'
import type { FrameHighlight } from '../../shared/frame'

/** The four settings as saved: read loosely, a hand-edited file must not break the pages. */
export interface ItemHighlightSettings {
  itemHighlight: string
  itemHighlightColor: string
  itemHighlightStyle: string
  itemHighlightCustomColor: string | null
}

/** The preset colours: the fill's token and the outline's (the `-text` one where the token has it). */
export const HIGHLIGHT_PRESETS: Record<Exclude<ItemHighlightColor, 'custom'>, { name: string; fill: string; line: string }> = {
  orange: { name: 'Orange', fill: 'var(--agent)', line: 'var(--agent-text)' },
  blue: { name: 'Blue', fill: 'var(--info)', line: 'var(--info)' },
  green: { name: 'Green', fill: 'var(--success)', line: 'var(--success-text)' },
  purple: { name: 'Purple', fill: 'var(--merged)', line: 'var(--merged)' },
  grey: { name: 'Grey', fill: 'var(--primary)', line: 'var(--primary)' }
}

/** A custom colour's lightness is kept within these per theme, its hue and chroma as picked: readable on either. */
export const CUSTOM_LIGHTNESS = { light: [0.42, 0.58], dark: [0.68, 0.85] } as const

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T => (values as readonly string[]).includes(value)

/** The colour as saved, orange for one Renshi does not know. */
export const highlightColor = (s: ItemHighlightSettings): ItemHighlightColor => (isOneOf(ITEM_HIGHLIGHT_COLORS, s.itemHighlightColor) ? s.itemHighlightColor : 'orange')

/** The saved custom colour, or null when there is none or it is not `#rrggbb`. */
export const customHex = (s: ItemHighlightSettings): string | null =>
  typeof s.itemHighlightCustomColor === 'string' && HEX_COLOR.test(s.itemHighlightCustomColor.toLowerCase()) ? s.itemHighlightCustomColor.toLowerCase() : null

/** A picked colour fitted to the theme, as an `oklch(…)`; null for a malformed hex. */
export function fittedCustom(hex: string, dark: boolean): string | null {
  const color = hexToOklch(hex)
  if (!color) return null
  const [min, max] = CUSTOM_LIGHTNESS[dark ? 'dark' : 'light']
  return formatOklch({ ...color, l: Math.min(max, Math.max(min, color.l)) })
}

/** What an app page draws for the setting (`FrameState.highlight`), or undefined when it is Off. */
export function itemHighlightLook(s: ItemHighlightSettings, dark: boolean): FrameHighlight | undefined {
  if (s.itemHighlight === 'off') return undefined
  const mode = s.itemHighlight === 'always' ? 'always' : 'hover'
  const style: ItemHighlightStyle = isOneOf(ITEM_HIGHLIGHT_STYLES, s.itemHighlightStyle) ? s.itemHighlightStyle : ITEM_HIGHLIGHT_STYLES[0]
  const color = highlightColor(s)
  if (color === 'custom') {
    const hex = customHex(s)
    const fitted = hex && fittedCustom(hex, dark)
    if (fitted) return { mode, style, fill: fitted, line: fitted }
  }
  const preset = HIGHLIGHT_PRESETS[color === 'custom' ? 'orange' : color]
  return { mode, style, fill: preset.fill, line: preset.line }
}

/** The highlight a page in a place gets: none while check_app takes its picture (any `look`, `plain` included). */
export const pageHighlight = (s: ItemHighlightSettings, look: PreviewLook | undefined, dark: boolean): FrameHighlight | undefined =>
  look ? undefined : itemHighlightLook(s, dark)

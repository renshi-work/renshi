/**
 * The highlight of what an app page can hand to the agent (the elements spread with `draggable(item)`): when it shows,
 * in which colour and style. Settings → Appearance; the look is resolved in `renderer/item-highlight/look.ts`.
 */
export const ITEM_HIGHLIGHT_MODES = ['off', 'hover', 'always'] as const
export type ItemHighlightMode = (typeof ITEM_HIGHLIGHT_MODES)[number]

export const ITEM_HIGHLIGHT_COLORS = ['orange', 'blue', 'green', 'purple', 'grey', 'custom'] as const
export type ItemHighlightColor = (typeof ITEM_HIGHLIGHT_COLORS)[number]

export const ITEM_HIGHLIGHT_STYLES = ['fill-outline', 'fill', 'outline'] as const
export type ItemHighlightStyle = (typeof ITEM_HIGHLIGHT_STYLES)[number]

/** A colour as saved: `#rrggbb`, lowercase. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/

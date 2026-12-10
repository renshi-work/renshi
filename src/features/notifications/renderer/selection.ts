/**
 * The Notifications list's selection, as in any list: one open, or several together (⌘A, Shift or ⌘ with a click,
 * Shift with the arrows, Home / End). Each function takes the ids shown, in order, and returns what the screen's
 * place (`NotificationsPlace` in ./list.ts) becomes. Pure, so it is tested without a screen.
 */

export interface Selection {
  /** The open one; with several selected, the one a range (Shift) starts from. */
  selected: string | null
  /** Several selected; empty when one (or none) is simply open. */
  together: string[]
  /** Where the last range ended: the arrows go on from there. */
  lead: string | null
}

/** One open (or none). */
export const selectOne = (id: string | null): Selection => ({ selected: id, together: [], lead: null })

/** Several, from `from` to `to`; one left is simply open. */
export const selectTogether = (ids: string[], from: string | null, to: string | null): Selection =>
  ids.length > 1 ? { selected: from, together: ids, lead: to } : selectOne(ids[0] ?? null)

/** Shift with a click or an arrow: from the one selected first to this one. */
export function extendTo(shown: string[], selected: string | null, id: string): Selection {
  const [from, to] = [shown.indexOf(selected ?? ''), shown.indexOf(id)]
  if (from < 0) return selectOne(id)
  return selectTogether(shown.slice(Math.min(from, to), Math.max(from, to) + 1), selected, id)
}

/** ⌘ or Ctrl with a click: in or out of what is acted on now (`acting`: those together, or the open one). */
export function toggleIn(acting: string[], selected: string | null, id: string): Selection {
  const out = acting.includes(id)
  const after = out ? acting.filter((other) => other !== id) : [...acting, id]
  return selectTogether(after, !out ? id : selected !== id ? selected : after[0], id)
}

/** ⌘A / Ctrl+A: the whole list. */
export const selectAll = (shown: string[], selected: string | null): Selection => selectTogether(shown, selected, null)

/** Home / End (⌘↑ / ⌘↓): the first or last one, open, or with Shift the range up to it. Unchanged with none shown. */
export function toEdge(shown: string[], selected: string | null, end: 'first' | 'last', extend: boolean): Selection | undefined {
  const edge = shown.at(end === 'first' ? 0 : -1)
  if (edge === undefined) return undefined
  return extend ? extendTo(shown, selected, edge) : selectOne(edge)
}

/** ↓ / ↑ (j / k): the next or previous one from where the last range ended, or with Shift the range up to it. */
export function step(shown: string[], selection: Selection, by: 1 | -1, extend: boolean): Selection | undefined {
  const lead = selection.lead ?? selection.selected
  const to = shown[shown.indexOf(lead ?? '') + by]
  if (to === undefined) return undefined
  return extend ? extendTo(shown, selection.selected, to) : selectOne(to)
}

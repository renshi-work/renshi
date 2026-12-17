import type { ListQuery, MailSelection } from './types'

/**
 * The conversations ticked in a list, pure (`mail-pages.test.ts`): some by their thread ids, or every one a query
 * matches but those unticked since (`all`, "Select all 248 that match"). Each change gives a new selection.
 */

export const NONE: MailSelection = { mode: 'ids', ids: [] }

/** Every conversation `query` matches (`count` of them now), but `except`. */
export function all(query: ListQuery, count: number, except: string[] = []): MailSelection {
  return { mode: 'all', query, count, except }
}

export function isSelected(selection: MailSelection, thread: string): boolean {
  return selection.mode === 'ids' ? selection.ids.includes(thread) : !selection.except.includes(thread)
}

/** How many are ticked: all of them, not only those loaded. */
export function selectedCount(selection: MailSelection): number {
  return selection.mode === 'ids' ? selection.ids.length : Math.max(0, selection.count - selection.except.length)
}

export function isEmpty(selection: MailSelection): boolean {
  return selectedCount(selection) === 0
}

/** Those of `order` (the rows loaded) that are ticked, in its order. */
export function selectedOf(selection: MailSelection, order: string[]): string[] {
  return order.filter((t) => isSelected(selection, t))
}

/** Ticks or unticks one, which becomes the anchor ⇧-click extends from. */
export function toggle(selection: MailSelection, thread: string): MailSelection {
  return set(selection, [thread], !isSelected(selection, thread), thread)
}

/** Ticks (`on`) or unticks these, `anchor` the new anchor. */
export function set(selection: MailSelection, threads: string[], on: boolean, anchor?: string): MailSelection {
  if (selection.mode === 'ids') {
    const ids = on ? [...selection.ids, ...threads.filter((t) => !selection.ids.includes(t))] : selection.ids.filter((t) => !threads.includes(t))
    return { mode: 'ids', ids, ...(anchor !== undefined ? { anchor } : selection.anchor !== undefined && { anchor: selection.anchor }) }
  }
  const except = on ? selection.except.filter((t) => !threads.includes(t)) : [...selection.except, ...threads.filter((t) => !selection.except.includes(t))]
  return { ...selection, except, ...(anchor !== undefined && { anchor }) }
}

/**
 * ⇧-click: the rows from the anchor to `thread` take the anchor's state (ticked: all ticked; unticked: all cleared). No
 * anchor in `order`: `thread` is toggled.
 */
export function rangeTo(selection: MailSelection, order: string[], thread: string): MailSelection {
  const from = anchorOf(selection)
  const a = from === undefined ? -1 : order.indexOf(from)
  const b = order.indexOf(thread)
  if (a < 0 || b < 0) return toggle(selection, thread)
  const [lo, hi] = a < b ? [a, b] : [b, a]
  return set(selection, order.slice(lo, hi + 1), isSelected(selection, from!), thread)
}

/**
 * ⇧J / ⇧K: ticks the keyboard's row and the next one in `step`'s direction, which becomes the keyboard's row. At the
 * list's end the row alone is ticked.
 */
export function extend(selection: MailSelection, order: string[], at: string | undefined, step: 1 | -1): { selection: MailSelection; at?: string } {
  if (!order.length) return { selection, at }
  const i = at === undefined ? -1 : order.indexOf(at)
  if (i < 0) {
    const first = order[step > 0 ? 0 : order.length - 1]
    return { selection: set(selection, [first], true, first), at: first }
  }
  const next = order[i + step]
  const threads = next === undefined ? [order[i]] : [order[i], next]
  return { selection: set(selection, threads, true, next ?? order[i]), at: next ?? order[i] }
}

/** Where ⇧-click extends from. */
export function anchorOf(selection: MailSelection): string | undefined {
  return selection.anchor
}

/** The ids mode's ids; the all mode's loaded rows that are ticked (`order`). */
export function idsOf(selection: MailSelection, order: string[]): string[] {
  return selection.mode === 'ids' ? selection.ids : selectedOf(selection, order)
}

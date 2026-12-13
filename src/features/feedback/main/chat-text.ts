/** The part of a transcript "Conversation" sends: whole turns, counted back from the end by the user's messages. */

interface Item {
  kind: string
  /** A user message's words. */
  text?: string
}

/** A user message's line in the dialog's choices: its first line with words, cut to this many characters. */
const LINE_MAX = 140

/** How many turns a transcript has: one per user message. */
export const countTurns = (items: readonly Item[]): number => items.filter((i) => i.kind === 'user').length

/** The items from the `last`-th user message from the end (all of them for `'all'` or more turns than there are). */
export function lastTurns<T extends Item>(items: readonly T[], last: number | 'all'): T[] {
  if (last === 'all') return [...items]
  if (last < 1) return []
  let seen = 0
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].kind === 'user' && ++seen === last) return items.slice(i)
  }
  return [...items]
}

/** The user's messages among `items`, oldest first, each as one line (its first with words); an attachment alone, a dash. */
export function userLines(items: readonly Item[]): string[] {
  return items
    .filter((i) => i.kind === 'user')
    .map((i) => {
      const line = (i.text ?? '').split('\n').find((l) => l.trim())?.trim() ?? ''
      return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line || '—'
    })
}

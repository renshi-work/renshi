/** The part of a transcript "Conversation" sends: whole turns, counted back from the end by the user's messages. */

interface Item {
  kind: string
}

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

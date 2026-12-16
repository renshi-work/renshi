/** The keyboard of a list tab's tree (ItemTree, Files' FileTree), without its rows: what a key does there. */

/** A row the keyboard reaches, in the order shown. */
export interface TreeKeyRow {
  key: string
  name: string
  /** Set on rows that fold. */
  expanded?: boolean
  /** The row this one sits in. */
  parent: string | null
}

/** What a key does: focus a row (undefined: none to go to), fold or unfold one, or open it. */
export type TreeKeyMove = { focus: string | undefined } | { fold: string; open: boolean } | { activate: string }

/** Arrows move and fold, Home / End, ↵ / Space open; null for any other key. `at` is the focused row's index. */
export function treeKeyMove(rows: TreeKeyRow[], at: number, key: string): TreeKeyMove | null {
  const row = rows[at]
  if (!row) return null
  switch (key) {
    case 'ArrowDown':
      return { focus: rows[at + 1]?.key }
    case 'ArrowUp':
      return { focus: rows[at - 1]?.key }
    case 'Home':
      return { focus: rows[0].key }
    case 'End':
      return { focus: rows.at(-1)?.key }
    case 'ArrowRight':
      if (row.expanded === false) return { fold: row.key, open: true }
      return { focus: row.expanded && rows[at + 1]?.parent === row.key ? rows[at + 1].key : undefined }
    case 'ArrowLeft':
      return row.expanded ? { fold: row.key, open: false } : { focus: rows.find((r) => r.key === row.parent)?.key }
    case 'Enter':
    case ' ':
      return { activate: row.key }
    default:
      return null
  }
}

/** The row to go to when `key` left: of those before and after it in the old `order`, the next still in `keys`, else the one before. */
export function nearestKept(order: readonly string[], key: string, keys: readonly string[]): string | undefined {
  const at = order.indexOf(key)
  return order.slice(at + 1).find((k) => keys.includes(k)) ?? order.slice(0, Math.max(at, 0)).findLast((k) => keys.includes(k)) ?? keys[0]
}

/** Type-ahead: the next row whose name starts with `text`, around the end; the focused one too once several letters are typed. */
export function typeAhead(rows: TreeKeyRow[], at: number, text: string): string | undefined {
  const from = text.length === 1 ? at + 1 : at
  return [...rows.slice(from), ...rows.slice(0, from)].find((r) => r.name.toLowerCase().startsWith(text.toLowerCase()))?.key
}

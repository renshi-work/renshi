/**
 * How the composer's @ menu ranks a candidate against what was typed after "@". Lower is better; -1: no match.
 * 0: the name starts with the query (or, for a query with a "/", the path does); 1: a word of the name does; 2: the name or path holds it;
 * 3: its letters come in order along the path. Case and the path's separators do not matter.
 */
export function mentionRank(name: string, path: string, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  const n = name.toLowerCase()
  const p = path.toLowerCase().replace(/\\/g, '/')
  if (n.startsWith(q) || (q.includes('/') && p.startsWith(q))) return 0
  if (n.split(/[^a-z0-9]+/).some((w) => w && w.startsWith(q))) return 1
  if (n.includes(q) || p.includes(q)) return 2
  let i = 0
  for (const c of p) if (c === q[i]) i++
  return i === q.length ? 3 : -1
}

/** The words after "@" at the caret, when "@" starts a word (so an e-mail address never opens the menu). */
export function mentionQuery(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at === -1) return null
  const prev = before[at - 1]
  if (at > 0 && prev !== undefined && !/\s|￼/.test(prev)) return null
  const query = before.slice(at + 1)
  // A space keeps it open (titles have spaces), but not two, nor a line break.
  if (/\n|\s{2}|￼/.test(query) || query.length > 80) return null
  return { query, start: at }
}

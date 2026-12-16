/** A piece of text, `hit` where it matches the search. */
export interface TextPart {
  text: string
  hit: boolean
}

/**
 * A search result as it reads: the file's name and its folder, what matches the query marked. In the name when it is
 * there, else along the path (a query with "/" may cross from one to the other); letters merely in order mark nothing.
 */
export function foundParts(path: string, query: string): { name: TextPart[]; folder: TextPart[] } {
  const start = path.lastIndexOf('/') + 1
  const q = query.trim().replace(/\\/g, '/').toLowerCase()
  const text = path.toLowerCase()
  const inName = q ? text.indexOf(q, start) : -1
  const from = inName >= 0 ? inName : q ? text.indexOf(q) : -1
  const to = from + q.length
  const parts = (a: number, b: number): TextPart[] => {
    const [x, y] = from < 0 ? [b, b] : [Math.min(Math.max(from, a), b), Math.min(Math.max(to, a), b)]
    return [
      { text: path.slice(a, x), hit: false },
      { text: path.slice(x, y), hit: true },
      { text: path.slice(y, b), hit: false }
    ].filter((part) => part.text)
  }
  return { name: parts(start, path.length), folder: parts(0, Math.max(start - 1, 0)) }
}

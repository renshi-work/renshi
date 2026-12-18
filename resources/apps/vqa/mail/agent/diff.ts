/**
 * The agent's change to a draft, word by word (the reply review's Keep / Revert): the text before (`Draft.previous`) and
 * after, as runs kept, removed and added. Pure, so `mail-agent-pages.test.ts` reads it.
 */

export type DiffPart = { kind: 'same' | 'del' | 'ins'; text: string }

/** Past this many word pairs the change is shown whole: all removed, all added. */
const MAX_CELLS = 4_000_000

/** Words and the spaces after them; a line break is its own token, so paragraphs stay. */
export function tokens(text: string): string[] {
  return text.match(/\n|[^\S\n]+|[^\s]+/g) ?? []
}

/** The runs from `before` to `after` (longest common subsequence of their words), neighbours of a kind merged. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokens(before)
  const b = tokens(after)
  // The common start and end first: most changes touch a part.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const midA = a.slice(start, a.length - end)
  const midB = b.slice(start, b.length - end)
  const parts: DiffPart[] = []
  const push = (kind: DiffPart['kind'], text: string) => {
    if (!text) return
    const last = parts.at(-1)
    if (last?.kind === kind) last.text += text
    else parts.push({ kind, text })
  }
  push('same', a.slice(0, start).join(''))
  if (midA.length * midB.length > MAX_CELLS) {
    push('del', midA.join(''))
    push('ins', midB.join(''))
  } else {
    // lcs[i][j]: the common length of midA[i…] and midB[j…].
    const n = midA.length
    const m = midB.length
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    let i = 0
    let j = 0
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        push('same', midA[i])
        i++
        j++
      } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) push('ins', midB[j++])
      else push('del', midA[i++])
    }
  }
  push('same', a.slice(a.length - end).join(''))
  return tidy(parts)
}

/**
 * One change is one removal then one addition: the changed runs next to each other, and a space alone between two of
 * them, are joined, so "a b" → "c d" reads as one change and not four.
 */
function tidy(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = []
  let k = 0
  while (k < parts.length) {
    if (parts[k].kind === 'same') {
      out.push({ ...parts[k++] })
      continue
    }
    let del = ''
    let ins = ''
    while (k < parts.length) {
      const p = parts[k]
      if (p.kind === 'del') del += p.text
      else if (p.kind === 'ins') ins += p.text
      else if (/^[^\S\n]+$/.test(p.text) && parts[k + 1] && parts[k + 1].kind !== 'same') {
        del += p.text
        ins += p.text
      } else break
      k++
    }
    if (del) out.push({ kind: 'del', text: del })
    if (ins) out.push({ kind: 'ins', text: ins })
  }
  return out
}

/** "59 words → 22". */
export function wordCountChange(before: string, after: string): string {
  const count = (t: string) => t.split(/\s+/).filter(Boolean).length
  return `${count(before)} words → ${count(after)}`
}

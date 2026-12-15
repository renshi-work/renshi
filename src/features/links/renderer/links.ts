export type LinkifiedSegment = { kind: 'text'; text: string } | { kind: 'url'; text: string }

// Quotes, angle brackets and full-width (CJK) punctuation never belong to a URL written in text.
const URL_PATTERN = /https?:\/\/[^\s<>"'`“”‘’«»‹›。、，！？：；（）【】「」『』〈〉《》]+/gi
/** Punctuation that ends a sentence (or markdown emphasis around the URL) rather than the URL. */
const TRAILING = /[.,;:!?*~]+$/
/** Closing brackets kept only when the URL opened them: "(see https://x.io/a)", "[https://x.io]". */
const BRACKETS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }

/** A URL's site (scheme, host, port); null for what is not one. */
export function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * Splits plain text into text and http(s) URL segments. Trailing punctuation and emphasis marks
 * stay out of a URL ("**https://x.io**"), and so does a closing bracket the URL did not open:
 * "(see https://x.io/a)".
 */
export function linkify(text: string): LinkifiedSegment[] {
  const segments: LinkifiedSegment[] = []
  let last = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    let url = match[0]
    for (;;) {
      const trimmed = url.replace(TRAILING, '')
      const close = trimmed.at(-1) ?? ''
      const unbalanced = close in BRACKETS && count(trimmed, BRACKETS[close]) < count(trimmed, close)
      const next = unbalanced ? trimmed.slice(0, -1) : trimmed
      if (next === url) break
      url = next
    }
    if (!/^https?:\/\/[^/]/i.test(url)) continue
    const start = match.index
    if (start > last) segments.push({ kind: 'text', text: text.slice(last, start) })
    segments.push({ kind: 'url', text: url })
    last = start + url.length
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) })
  return segments
}

const count = (s: string, c: string) => s.split(c).length - 1

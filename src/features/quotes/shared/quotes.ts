/** A passage of the transcript the user replies to (`TranscriptQuote`): the rules both processes share. */

/** The longest passage kept; past it the quote is cut and ends with "…". */
export const QUOTE_MAX_CHARS = 6000

/** The longest comment kept. */
export const QUOTE_COMMENT_MAX_CHARS = 20000

/**
 * A selected passage as it is kept: line ends unified, spaces at line ends and blank lines at both ends
 * dropped, at most two blank lines in a row, cut at QUOTE_MAX_CHARS.
 */
export function normaliseQuote(text: string): string {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
  const quote = lines
    .join('\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .replace(/^\n+|\n+$/g, '')
  if (quote.length <= QUOTE_MAX_CHARS) return quote
  return `${quote.slice(0, QUOTE_MAX_CHARS).trimEnd()}…`
}

/** A reply's name on its pill: the user's comment on one line, cut at `max` (the passage, in quotation marks, if it has none). */
export function quoteTitle({ quote, comment }: { quote: string; comment: string }, max = 40): string {
  const cut = (text: string) => {
    const line = text.replace(/\s+/g, ' ').trim()
    return line.length > max ? `${line.slice(0, max).trimEnd()}…` : line
  }
  return cut(comment) || `“${cut(quote)}”`
}

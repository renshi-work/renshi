import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { QUOTE_COMMENT_MAX_CHARS, normaliseQuote, type QuoteInput, type QuoteSource, type TranscriptQuote } from '../shared'

const SOURCES: QuoteSource[] = ['agent', 'user', 'tool', 'mixed']

/** A quote as the renderer sent it, checked: the passage normalised, a comment required. */
export function checkedQuote(input: QuoteInput): QuoteInput {
  const quote = normaliseQuote(String(input?.quote ?? ''))
  const comment = checkedComment(input?.comment)
  if (!quote) throw new Error('Select a passage first.')
  const source = SOURCES.includes(input.source) ? input.source : 'mixed'
  const tool = source === 'tool' && typeof input.tool === 'string' && input.tool ? input.tool.slice(0, 200) : undefined
  return { itemId: String(input.itemId ?? '').slice(0, 200), source, ...(tool && { tool }), quote, comment }
}

export function checkedComment(comment: unknown): string {
  const text = typeof comment === 'string' ? comment.trim().slice(0, QUOTE_COMMENT_MAX_CHARS) : ''
  if (!text) throw new Error('Write a comment.')
  return text
}

/** Writes quote.json, the quote's machine-readable copy, in its folder. */
export function writeQuote(quote: TranscriptQuote) {
  writeFileSync(join(quote.dir, 'quote.json'), JSON.stringify(quote, null, 2))
}

/** A passage of this chat the user replies to: where it came from, the passage, then their comment. */
export function quotePrompt(q: Pick<TranscriptQuote, 'source' | 'tool' | 'quote' | 'comment'>): string {
  const heading =
    q.source === 'agent'
      ? 'Part of your earlier answer'
      : q.source === 'user'
        ? "Part of the user's earlier message"
        : q.source === 'tool'
          ? `Part of the output of the \`${q.tool || 'tool'}\` call`
          : 'Part of the conversation'
  return [
    `# ${heading}`,
    'The user selected this passage of the conversation above and replies to it:',
    '',
    ...q.quote.split('\n').map((line) => (line ? `> ${line}` : '>')),
    '',
    "The user's comment:",
    '',
    q.comment.trim()
  ].join('\n')
}

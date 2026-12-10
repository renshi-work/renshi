import { describe, expect, it } from 'vitest'
import { QUOTE_MAX_CHARS, normaliseQuote, quoteTitle } from './quotes'

describe('normaliseQuote', () => {
  it('trims blank lines at both ends and spaces at line ends', () => {
    expect(normaliseQuote('\n\n  First line   \nSecond\t\n\n')).toBe('  First line\nSecond')
  })

  it('keeps at most two blank lines in a row', () => {
    expect(normaliseQuote('a\n\n\n\n\n\nb')).toBe('a\n\n\nb')
    expect(normaliseQuote('a\n\nb')).toBe('a\n\nb')
  })

  it('unifies line ends and non-breaking spaces', () => {
    expect(normaliseQuote('a\r\nb\rc d')).toBe('a\nb\nc d')
  })

  it('cuts a long passage and ends it with an ellipsis', () => {
    const quote = normaliseQuote('x'.repeat(QUOTE_MAX_CHARS + 50))
    expect(quote).toHaveLength(QUOTE_MAX_CHARS + 1)
    expect(quote.endsWith('…')).toBe(true)
  })
})

describe('quoteTitle', () => {
  it('shows the start of the comment on one line', () => {
    expect(quoteTitle({ quote: 'The login page', comment: 'Fix this\nfirst' })).toBe('Fix this first')
    expect(quoteTitle({ quote: 'x', comment: 'a'.repeat(50) }, 10)).toBe(`${'a'.repeat(10)}…`)
  })
  it('falls back to the passage in quotation marks without a comment', () => {
    expect(quoteTitle({ quote: 'The login\npage', comment: ' ' })).toBe('“The login page”')
  })
})

import { describe, expect, it } from 'vitest'
import { psQuote, shQuote } from './quote'

describe('quoting for the shells', () => {
  it('doubles every quote PowerShell ends a string at, the curly ones too', () => {
    expect(psQuote("it's")).toBe("'it''s'")
    expect(psQuote('Anouar’s ‘notes’ ‚a‛.txt')).toBe("'Anouar’’s ‘‘notes’’ ‚‚a‛‛.txt'")
    expect(psQuote('a’; Start-Process calc; ’.txt')).toBe("'a’’; Start-Process calc; ’’.txt'")
    expect(psQuote('$x "y"')).toBe("'$x \"y\"'")
  })

  it('quotes for a POSIX shell', () => {
    expect(shQuote("it's")).toBe("'it'\\''s'")
  })
})

import { describe, expect, it } from 'vitest'
import { pastedTextTitle } from './uploads'

describe('a long paste is named by its first words (design 6f9yMfDJ)', () => {
  it('the first line with words, then the lines', () => {
    expect(pastedTextTitle('\n\n  Error:   locator.click\n  at x', 42)).toBe('Error: locator.click · 42 lines')
  })

  it('cuts long words', () => {
    expect(pastedTextTitle('Error: locator.click: Timeout 30000ms exceeded while waiting', 3)).toBe('Error: locator.click: Timeout 30000m… · 3 lines')
  })

  it('no words: "Pasted text"', () => {
    expect(pastedTextTitle('   \n', 1)).toBe('Pasted text · 1 line')
    expect(pastedTextTitle(undefined, 12)).toBe('Pasted text · 12 lines')
  })
})

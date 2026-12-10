import { describe, expect, it } from 'vitest'
import { resolveTextAnchor, type TextAnchor } from './artifact-editor'

/** A document's text with one position per character, as `docText` gives it (positions start at 1, inside the first block). */
const doc = (text: string) => ({ text, pos: [...text].map((_, i) => i + 1) })
const anchor = (quote: string, prefix: string, suffix: string): TextAnchor => ({ type: 'text', quote, prefix, suffix })

describe('resolveTextAnchor (where a commented passage is now; null = outdated)', () => {
  const before = 'Given a signed-in customer and a cart with two items'
  const and = anchor('and', 'Given a signed-in customer ', ' a cart with two items')

  it('finds the passage where it was, positions spanning the quote', () => {
    const at = before.indexOf('and')
    expect(resolveTextAnchor(doc(before), and)).toEqual({ from: at + 1, to: at + 4 })
  })

  it('follows a short quote that moved with its surroundings', () => {
    const text = `# Checkout\n\n${before}`
    const at = text.indexOf('and')
    expect(resolveTextAnchor(doc(text), and)).toEqual({ from: at + 1, to: at + 4 })
  })

  it('detaches a short quote whose passage was deleted rather than moving it to the same word elsewhere', () => {
    expect(resolveTextAnchor(doc('Search and filter the orders list'), and)).toBeNull()
  })

  it('keeps a short quote while at least 8 characters of one side still match', () => {
    const text = 'Given a signed-in customer and an empty cart'
    expect(resolveTextAnchor(doc(text), and)).not.toBeNull()
  })

  it('finds a distinctive quote (24 characters or more) even when its surroundings changed', () => {
    const long = anchor('the refund reaches the original card', 'Then ', '.')
    expect(resolveTextAnchor(doc('After a week, the refund reaches the original card in full'), long)).not.toBeNull()
  })

  it('picks, among several matches, the one whose surroundings fit best', () => {
    const text = 'Pay and confirm. Given a signed-in customer and a cart with two items'
    const at = text.lastIndexOf('and')
    expect(resolveTextAnchor(doc(text), and)).toEqual({ from: at + 1, to: at + 4 })
  })

  it('has nothing to find for an empty quote, or a quote no longer in the text', () => {
    expect(resolveTextAnchor(doc(before), anchor('', '', ''))).toBeNull()
    expect(resolveTextAnchor(doc(before), anchor('three items', 'with ', ''))).toBeNull()
  })
})

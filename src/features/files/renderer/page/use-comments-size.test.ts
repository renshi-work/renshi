import { describe, expect, it } from 'vitest'
import { parseHeight, parseWidth } from './use-comments-size'

describe('parseWidth', () => {
  it('keeps a saved width between 280 and 480 px', () => {
    expect(parseWidth('360')).toBe(360)
    expect(parseWidth('100')).toBe(280)
    expect(parseWidth('900')).toBe(480)
  })

  it('falls back to 320 px for what is not a number', () => {
    expect(parseWidth(null)).toBe(320)
    expect(parseWidth('')).toBe(320)
    expect(parseWidth('wide')).toBe(320)
  })
})

describe('parseHeight', () => {
  it('keeps a saved height at most 60% of the pane', () => {
    expect(parseHeight('45.5')).toBe(45.5)
    expect(parseHeight('80')).toBe(60)
    expect(parseHeight('-5')).toBe(10)
  })

  it('falls back to 40% for what is not a number', () => {
    expect(parseHeight(null)).toBe(40)
    expect(parseHeight('tall')).toBe(40)
    expect(parseHeight('Infinity')).toBe(40)
  })
})

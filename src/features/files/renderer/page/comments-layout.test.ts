import { describe, expect, it } from 'vitest'
import { commentsLayout } from './comments-layout'

describe('commentsLayout', () => {
  it('puts the panel beside the text from 672 px, under it below', () => {
    expect(commentsLayout(671, true)).toBe('under')
    expect(commentsLayout(672, true)).toBe('beside')
    expect(commentsLayout(1200, true)).toBe('beside')
  })

  it('makes an empty panel under the text a fixed block', () => {
    expect(commentsLayout(500, false)).toBe('under-empty')
  })

  it('keeps an empty panel beside the text', () => {
    expect(commentsLayout(672, false)).toBe('beside')
  })

  it('takes a pane not measured yet as wide', () => {
    expect(commentsLayout(0, false)).toBe('beside')
  })
})

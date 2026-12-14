import { describe, expect, it } from 'vitest'
import { askFocusAfter } from './ask-focus'

describe('askFocusAfter', () => {
  it('the key it mounted with asks nothing', () => {
    const state = { key: 3, pending: false }
    expect(askFocusAfter(state, 3)).toBe(state)
  })

  it('a new key asks for the keyboard', () => {
    expect(askFocusAfter({ key: 0, pending: false }, 1)).toEqual({ key: 1, pending: true })
  })

  it("another chat's Review (the key back to 0) drops a waiting ask", () => {
    const asked = askFocusAfter({ key: 0, pending: false }, 1)
    expect(askFocusAfter(asked, 0)).toEqual({ key: 0, pending: false })
  })

  it('a Review of this chat again asks again', () => {
    const dropped = askFocusAfter(askFocusAfter({ key: 0, pending: false }, 1), 0)
    expect(askFocusAfter(dropped, 2)).toEqual({ key: 2, pending: true })
  })
})

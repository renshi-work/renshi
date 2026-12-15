import { describe, expect, it } from 'vitest'
import { askFocusAfter, askFocusTake } from './ask-focus'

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

  it('waits until the chat is shown, then focuses its question once', () => {
    const asked = { key: 1, pending: true }
    expect(askFocusTake(asked, { active: false, request: true })).toEqual({ state: asked, focus: false })
    const taken = askFocusTake(asked, { active: true, request: true })
    expect(taken).toEqual({ state: { key: 1, pending: false }, focus: true })
    expect(askFocusTake(taken.state, { active: true, request: true }).focus).toBe(false)
  })

  it('a question gone before the chat shows drops the ask: a later question does not take the keyboard', () => {
    const shown = askFocusTake({ key: 1, pending: true }, { active: true, request: false })
    expect(shown).toEqual({ state: { key: 1, pending: false }, focus: false })
    expect(askFocusTake(shown.state, { active: true, request: true }).focus).toBe(false)
  })

  it('a Review of this chat again asks again', () => {
    const dropped = askFocusAfter(askFocusAfter({ key: 0, pending: false }, 1), 0)
    expect(askFocusAfter(dropped, 2)).toEqual({ key: 2, pending: true })
  })
})

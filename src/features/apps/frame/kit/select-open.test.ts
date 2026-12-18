import { describe, expect, it } from 'vitest'
import { keepsSelectOpen } from './select-open'

describe('keepsSelectOpen', () => {
  it('drops a close made on the window resize', () => {
    expect(keepsSelectOpen(false, 'resize')).toBe(true)
  })

  it('lets the user close it: a press, a key, the window losing focus, no event', () => {
    for (const type of ['pointerdown', 'pointerup', 'keydown', 'blur', 'click', undefined]) {
      expect(keepsSelectOpen(false, type)).toBe(false)
    }
  })

  it('always lets it open', () => {
    expect(keepsSelectOpen(true, 'resize')).toBe(false)
    expect(keepsSelectOpen(true, 'pointerdown')).toBe(false)
  })
})

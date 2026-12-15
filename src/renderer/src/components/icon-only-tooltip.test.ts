import { describe, expect, it } from 'vitest'
import { opensIconOnlyTooltip } from './icon-only-tooltip'

const state = { iconOnly: true, hovered: false, focusVisible: false, pointer: false }

describe('opensIconOnlyTooltip', () => {
  it('opens on hover', () => {
    expect(opensIconOnlyTooltip({ ...state, hovered: true, pointer: true })).toBe(true)
  })

  it('opens on a focus from the keyboard', () => {
    expect(opensIconOnlyTooltip({ ...state, focusVisible: true })).toBe(true)
  })

  it('stays closed when a menu closed with the mouse gives the focus back', () => {
    expect(opensIconOnlyTooltip({ ...state, focusVisible: true, pointer: true })).toBe(false)
    expect(opensIconOnlyTooltip(state)).toBe(false)
  })

  it('never opens on a button that shows its label', () => {
    expect(opensIconOnlyTooltip({ iconOnly: false, hovered: true, focusVisible: true, pointer: false })).toBe(false)
  })
})

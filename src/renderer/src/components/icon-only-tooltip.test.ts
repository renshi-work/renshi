import { describe, expect, it } from 'vitest'
import { opensIconOnlyTooltip } from './icon-only-tooltip'

const state = { iconOnly: true, menuOpen: false, hovered: false, focusVisible: false, pointer: false }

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

  it('stays closed while the menu is open', () => {
    expect(opensIconOnlyTooltip({ ...state, menuOpen: true, hovered: true, pointer: true })).toBe(false)
  })

  it('never opens on a button that shows its label', () => {
    expect(opensIconOnlyTooltip({ ...state, iconOnly: false, hovered: true, focusVisible: true })).toBe(false)
  })
})

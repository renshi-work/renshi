import { describe, expect, it } from 'vitest'
import { labelReadable, opensIconOnlyTooltip } from './icon-only-tooltip'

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

describe('labelReadable', () => {
  it('takes a whole label, however short, and a cut one with a few letters left', () => {
    expect(labelReadable({ width: 16, fullWidth: 16 })).toBe(true)
    expect(labelReadable({ width: 39, fullWidth: 110 })).toBe(true)
  })

  it('refuses a label that is hidden or cut to about its ellipsis', () => {
    expect(labelReadable({ width: 0, fullWidth: 0 })).toBe(false)
    expect(labelReadable({ width: 0, fullWidth: 110 })).toBe(false)
    expect(labelReadable({ width: 10, fullWidth: 110 })).toBe(false)
  })
})

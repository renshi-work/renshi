import { describe, expect, it } from 'vitest'
import { isMac } from './platform'
import { spokenShortcut } from './shortcuts'

describe('spokenShortcut', () => {
  it('says the keys in words', () => {
    const mod = isMac ? 'Command' : 'Control'
    expect(spokenShortcut('mod+shift+t')).toBe(`${mod} Shift T`)
    expect(spokenShortcut('ctrl+tab')).toBe('Control Tab')
    expect(spokenShortcut('mod+.')).toBe(`${mod} Period`)
    expect(spokenShortcut('mod+,')).toBe(`${mod} Comma`)
    expect(spokenShortcut('mod+shift+down')).toBe(`${mod} Shift Down arrow`)
  })
})

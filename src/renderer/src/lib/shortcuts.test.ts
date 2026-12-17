import { describe, expect, it } from 'vitest'
import { isMac } from './platform'
import { ariaShortcut, shortcutLabel, spokenShortcut } from './shortcuts'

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

describe("an app's command keys", () => {
  it('are drawn one step after the other, a sequence with "then"', () => {
    expect(shortcutLabel('e')).toBe('E')
    expect(shortcutLabel('#')).toBe('#')
    expect(shortcutLabel('?')).toBe('?')
    expect(shortcutLabel('+')).toBe('+')
    expect(shortcutLabel('g i')).toBe('G then I')
    expect(shortcutLabel('shift+u')).toBe(isMac ? '⇧U' : 'Shift+U')
    expect(shortcutLabel('g shift+i')).toBe(isMac ? 'G then ⇧I' : 'G then Shift+I')
    expect(shortcutLabel('mod+shift+e')).toBe(isMac ? '⇧⌘E' : 'Ctrl+Shift+E')
  })

  it('are said with "then" between the steps, and have no aria-keyshortcuts as a sequence', () => {
    expect(spokenShortcut('g i')).toBe('G then I')
    expect(spokenShortcut('?')).toBe('Question mark')
    expect(ariaShortcut('g i')).toBe('')
    expect(ariaShortcut('shift+u')).toBe('Shift+U')
  })
})

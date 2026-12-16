import { describe, expect, it } from 'vitest'
import { clampSidebarWidth, keyedSidebarWidth, parseSidebarWidth, SIDEBAR_WIDTH } from './sidebar-width'

describe('parseSidebarWidth', () => {
  it('gives the default for nothing saved or a value that is not a number', () => {
    expect(parseSidebarWidth(null)).toBe(SIDEBAR_WIDTH.default)
    expect(parseSidebarWidth('')).toBe(SIDEBAR_WIDTH.default)
    expect(parseSidebarWidth('abc')).toBe(SIDEBAR_WIDTH.default)
  })

  it('keeps a saved width between 200 and 400 px, in whole px', () => {
    expect(parseSidebarWidth('150')).toBe(200)
    expect(parseSidebarWidth('512')).toBe(400)
    expect(parseSidebarWidth('300')).toBe(300)
    expect(parseSidebarWidth('300.6')).toBe(301)
  })
})

describe('clampSidebarWidth', () => {
  it('rounds and clamps', () => {
    expect(clampSidebarWidth(199.4)).toBe(200)
    expect(clampSidebarWidth(256.2)).toBe(256)
    expect(clampSidebarWidth(1000)).toBe(400)
  })
})

describe('keyedSidebarWidth', () => {
  it('moves by 16 px with the arrows, within the limits', () => {
    expect(keyedSidebarWidth('ArrowLeft', 256)).toBe(240)
    expect(keyedSidebarWidth('ArrowLeft', 210)).toBe(200)
    expect(keyedSidebarWidth('ArrowRight', 256)).toBe(272)
    expect(keyedSidebarWidth('ArrowRight', 390)).toBe(400)
  })

  it('goes to the limits with Home and End, and back to the default with Enter', () => {
    expect(keyedSidebarWidth('Home', 300)).toBe(200)
    expect(keyedSidebarWidth('End', 300)).toBe(400)
    expect(keyedSidebarWidth('Enter', 300)).toBe('reset')
  })

  it('ignores any other key', () => {
    expect(keyedSidebarWidth('a', 300)).toBeUndefined()
  })

  it('leaves a key with a modifier to the app (⌘← / ⌘→ switch chats)', () => {
    expect(keyedSidebarWidth('ArrowLeft', 300, { metaKey: true })).toBeUndefined()
    expect(keyedSidebarWidth('ArrowRight', 300, { ctrlKey: true })).toBeUndefined()
    expect(keyedSidebarWidth('Home', 300, { altKey: true })).toBeUndefined()
    expect(keyedSidebarWidth('Enter', 300, { shiftKey: true })).toBeUndefined()
    expect(keyedSidebarWidth('ArrowLeft', 300, { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false })).toBe(284)
  })
})

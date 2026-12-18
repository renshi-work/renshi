import { describe, expect, it } from 'vitest'
import { focusHeir, isCompact, isNarrowest, toolbarPlaces, type FocusPart } from './toolbar'

const wide = { pages: 1, compact: false, fullScreen: false, picking: false, recording: false }

describe('toolbarPlaces', () => {
  it('shows the row of pages from two pages on, and always in full screen', () => {
    expect(toolbarPlaces({ ...wide, pages: 0 }).row).toBe(false)
    expect(toolbarPlaces(wide).row).toBe(false)
    expect(toolbarPlaces({ ...wide, pages: 2 }).row).toBe(true)
    expect(toolbarPlaces({ ...wide, fullScreen: true }).row).toBe(true)
  })

  it('has every tool in a wide toolbar, Full screen too until it is entered', () => {
    const all = { row: false, fullScreen: true, comment: true, viewport: true, screenshot: true, addressFloor: true, siteView: true, pinned: true, puzzle: true }
    expect(toolbarPlaces(wide)).toEqual(all)
    expect(toolbarPlaces({ ...wide, picking: true })).toEqual(all)
    expect(toolbarPlaces({ ...wide, recording: true })).toEqual(all)
    expect(toolbarPlaces({ ...wide, fullScreen: true }).fullScreen).toBe(false)
  })

  it('leaves Comment, the viewport and Full screen to ⋯ in a narrow panel, the pinned extensions to the puzzle', () => {
    expect(toolbarPlaces({ ...wide, compact: true })).toEqual({ row: false, fullScreen: false, comment: false, viewport: false, screenshot: true, addressFloor: true, siteView: true, pinned: false, puzzle: true })
  })

  it('keeps Comment in a narrow toolbar while picking, in the place of Screenshot', () => {
    expect(toolbarPlaces({ ...wide, compact: true, picking: true })).toMatchObject({ comment: true, screenshot: false, addressFloor: true })
  })

  it('gives a narrow toolbar to Stop while recording', () => {
    // Add as a view leaves the address to ⋯ then.
    expect(toolbarPlaces({ ...wide, compact: true, recording: true })).toMatchObject({ comment: false, screenshot: false, addressFloor: false, siteView: false })
  })

  it('is not narrow until measured', () => {
    expect([0, 1, 639, 640].map(isCompact)).toEqual([false, true, true, false])
    expect([0, 420, 479, 480].map(isNarrowest)).toEqual([false, true, true, false])
  })

  it('folds the puzzle into ⋯ in the narrowest panel', () => {
    expect(toolbarPlaces({ ...wide, compact: true, narrowest: true })).toMatchObject({ pinned: false, puzzle: false })
  })
})

describe('focusHeir', () => {
  const among = (...parts: FocusPart[]) => (part: FocusPart) => parts.includes(part)

  it('gives a closed page’s focus to the page shown, or to New tab once the row is gone', () => {
    expect(focusHeir('tab', among('tab', 'new-tab', 'more'))).toBe('tab')
    expect(focusHeir('tab', among('new-tab', 'full-screen', 'more'))).toBe('new-tab')
  })

  it('follows New tab and Full screen to their new place', () => {
    expect(focusHeir('new-tab', among('tab', 'new-tab'))).toBe('new-tab')
    expect(focusHeir('full-screen', among('tab', 'new-tab', 'full-screen'))).toBe('full-screen')
  })

  it('falls back to ⋯, which holds what a narrow toolbar leaves out', () => {
    for (const lost of ['full-screen', 'comment', 'viewport', 'site-view'] as const) expect(focusHeir(lost, among('new-tab', 'more'))).toBe('more')
    expect(focusHeir('comment', among())).toBeUndefined()
  })

  it('gives a pinned icon’s focus to the next pinned one, else to the puzzle, else to ⋯', () => {
    expect(focusHeir('extension', among('extension', 'puzzle', 'more'))).toBe('extension')
    expect(focusHeir('extension', among('puzzle', 'more'))).toBe('puzzle')
    expect(focusHeir('extension', among('more'))).toBe('more')
    expect(focusHeir('puzzle', among('more'))).toBe('more')
  })
})

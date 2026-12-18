import { describe, expect, it } from 'vitest'
import type { Location } from 'react-router'
import { isWithin, leavesEmbedded } from './embedded'

const at = (pathname: string): Location => ({ pathname, search: '', hash: '', state: null, key: pathname })
const move = (within: string | undefined, from: string, to: string, historyAction: 'PUSH' | 'REPLACE' | 'POP' = 'PUSH') =>
  leavesEmbedded(within)({ currentLocation: at(from), nextLocation: at(to), historyAction: historyAction as never })

describe('an embedded page’s moves', () => {
  it('follows its own subtree in place: an app’s settings page and its pages under it', () => {
    expect(move('/settings', '/settings', '/settings/m/2')).toBe(false)
    expect(move('/settings', '/settings/m/2', '/settings')).toBe(false)
    expect(move('/settings/', '/settings/m/2', '/settings/m/3')).toBe(false)
  })

  it('leaves for a page outside it, or anywhere when it has none', () => {
    expect(move('/settings', '/settings', '/inbox')).toBe(true)
    expect(move('/settings', '/settings', '/settingsx')).toBe(true)
    expect(move(undefined, '/settings', '/settings/m/2')).toBe(true)
    expect(move(undefined, '/', '/issues/4')).toBe(true)
  })

  it('lets Renshi’s replaces, steps and the same page’s search pass', () => {
    expect(move(undefined, '/settings', '/inbox', 'REPLACE')).toBe(false)
    expect(move('/settings', '/settings/m/2', '/inbox', 'POP')).toBe(false)
    expect(move(undefined, '/list', '/list')).toBe(false)
  })

  it('reads a subtree by whole segments', () => {
    expect(isWithin('/settings', '/settings')).toBe(true)
    expect(isWithin('/settings/m/1', '/settings')).toBe(true)
    expect(isWithin('/settings-old', '/settings')).toBe(false)
    expect(isWithin('/settings', undefined)).toBe(false)
  })
})

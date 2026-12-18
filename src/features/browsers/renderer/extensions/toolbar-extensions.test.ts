import { describe, expect, it } from 'vitest'
import type { BrowserId } from '../../../../shared/core/ids'
import type { BrowserExtensionsState, ExtensionProgress, ToolbarExtension } from '../../shared'
import {
  addedAction,
  addingBytes,
  addingOn,
  addingPercent,
  extensionLabel,
  extensionsMenuRows,
  moreMenuExtensions,
  NO_EXTENSION_ROWS,
  reduceExtensionRows,
  toolbarExtensions,
  type ExtensionRowsState
} from './toolbar-extensions'

const OP = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'
const ext = (id: string, more: Partial<ToolbarExtension> = {}): ToolbarExtension => ({
  id,
  name: id,
  pinned: false,
  off: false,
  hidden: false,
  popup: true,
  options: false,
  ...more
})
const state = (items: ToolbarExtension[], controlled?: boolean): BrowserExtensionsState => ({ items, ...(controlled && { controlled }) })
const ids = (items: { id: string }[]) => items.map((i) => i.id)
const B1 = 'b1' as BrowserId
const B2 = 'b2' as BrowserId

describe('toolbarExtensions', () => {
  const wide = { compact: false }

  it('shows nothing on an identity without extensions, nor on a Private browser', () => {
    expect(toolbarExtensions(state([]), wide)).toEqual({ pinned: [], puzzle: false })
    expect(toolbarExtensions(undefined, wide)).toEqual({ pinned: [], puzzle: false })
  })

  it('shows the puzzle alone while none is pinned', () => {
    expect(toolbarExtensions(state([ext('a')]), wide)).toEqual({ pinned: [], puzzle: true })
  })

  it('pins the pinned ones in order, not the ones turned off', () => {
    const view = toolbarExtensions(state([ext('a', { pinned: true }), ext('b'), ext('c', { pinned: true, off: true }), ext('d', { pinned: true })]), wide)
    expect(ids(view.pinned)).toEqual(['a', 'd'])
  })

  it('keeps a hidden pinned one in a browser a chat controls (grey)', () => {
    const view = toolbarExtensions(state([ext('a', { pinned: true, hidden: true }), ext('b', { pinned: true })], true), wide)
    expect(view.pinned.map((i) => [i.id, i.hidden])).toEqual([
      ['a', true],
      ['b', false]
    ])
  })

  it('folds the pinned icons into the puzzle in a narrow toolbar', () => {
    expect(toolbarExtensions(state([ext('a', { pinned: true })]), { compact: true })).toEqual({ pinned: [], puzzle: true })
  })

  it('turns a place while one is added, and the puzzle comes with it', () => {
    const adding = { token: 't', identity: 'work', id: 'x', name: 'X' }
    expect(toolbarExtensions(state([]), { compact: false, adding })).toEqual({ pinned: [], adding, puzzle: true })
    // Once it is in the list, its own icon takes the place.
    expect(toolbarExtensions(state([ext('x', { pinned: true })]), { compact: false, adding }).adding).toBeUndefined()
    // Narrow: the puzzle says it.
    expect(toolbarExtensions(state([]), { compact: true, adding })).toEqual({ pinned: [], puzzle: true })
  })
})

describe('extensionsMenuRows', () => {
  it('lists every extension in order, the ones turned off grey', () => {
    expect(extensionsMenuRows(state([ext('a'), ext('b', { off: true }), ext('c')])).map((r) => [r.item.id, r.look])).toEqual([
      ['a', 'on'],
      ['b', 'off'],
      ['c', 'on']
    ])
  })

  it('in a browser a chat controls: the usable first, the hidden after, the ones turned off left out', () => {
    const rows = extensionsMenuRows(state([ext('op', { hidden: true }), ext('dr', { hidden: true }), ext('rd'), ext('bw', { off: true, hidden: true })], true))
    expect(rows.map((r) => [r.item.id, r.look])).toEqual([
      ['rd', 'on'],
      ['op', 'hidden'],
      ['dr', 'hidden']
    ])
  })

  it('has no rows on a Private browser', () => {
    expect(extensionsMenuRows(undefined)).toEqual([])
  })
})

describe('moreMenuExtensions', () => {
  it('offers Extensions… while the identity has none, then leaves it to the puzzle', () => {
    expect(moreMenuExtensions(true, state([]))).toBe('manage')
    expect(moreMenuExtensions(true, undefined)).toBe('manage')
    expect(moreMenuExtensions(true, state([ext('a', { off: true })]))).toBeNull()
  })

  it('says a Private browser has none', () => {
    expect(moreMenuExtensions(false, undefined)).toBe('private')
  })
})

describe('reduceExtensionRows', () => {
  const progress = (p: Partial<ExtensionProgress> & Pick<ExtensionProgress, 'phase'>): { type: 'progress'; progress: ExtensionProgress } => ({
    type: 'progress',
    progress: { token: 't1', identity: 'work', id: OP, name: '1Password', browserId: B1, ...p } as ExtensionProgress
  })
  const run = (...events: Parameters<typeof reduceExtensionRows>[1][]) => events.reduce<ExtensionRowsState>(reduceExtensionRows, NO_EXTENSION_ROWS)

  it('shows adding, then added, in the browser where it was asked', () => {
    let s = run(progress({ phase: 'adding', received: 10, total: 100 }))
    expect(s.rows[B1]).toMatchObject({ kind: 'adding', name: '1Password', received: 10, total: 100 })
    expect(addingOn(s, 'work')).toMatchObject({ token: 't1', id: OP })
    expect(s.rows[B2]).toBeUndefined()
    s = reduceExtensionRows(s, progress({ phase: 'added', popup: true, note: 'Sign in to your account in it.' }))
    expect(s.rows[B1]).toMatchObject({ kind: 'added', popup: true, note: 'Sign in to your account in it.' })
    expect(addingOn(s, 'work')).toBeUndefined()
  })

  it('says it failed, with the way on', () => {
    const s = run(progress({ phase: 'adding' }), progress({ phase: 'failed', message: 'The Chrome Web Store did not answer.', retry: true }))
    expect(s.rows[B1]).toMatchObject({ kind: 'failed', message: 'The Chrome Web Store did not answer.', retry: true })
    expect(s.adding).toEqual({})
  })

  it('drops its row when canceled, not another one', () => {
    expect(run(progress({ phase: 'adding' }), progress({ phase: 'canceled' })).rows).toEqual({})
    const other = run(progress({ phase: 'added', popup: false }), progress({ phase: 'canceled', token: 't2' }))
    expect(other.rows[B1]).toMatchObject({ kind: 'added' })
  })

  it('shows no row for an adding Settings started (no browser), only the toolbar’s turning place', () => {
    const s = run(progress({ phase: 'adding', browserId: undefined }))
    expect(s.rows).toEqual({})
    expect(addingOn(s, 'work')).toBeDefined()
    expect(addingOn(s, 'personal')).toBeUndefined()
  })

  it('says a Private browser has none when its store button is pressed, until dismissed', () => {
    let s = run({ type: 'private-store', browserId: B2, url: 'https://chromewebstore.google.com/detail/x' })
    expect(s.rows[B2]).toEqual({ kind: 'private-store', url: 'https://chromewebstore.google.com/detail/x' })
    s = reduceExtensionRows(s, { type: 'dismiss', browserId: B2 })
    expect(s.rows).toEqual({})
    expect(reduceExtensionRows(s, { type: 'dismiss', browserId: B2 })).toBe(s)
  })
})

describe('the rows’ words', () => {
  it('counts megabytes', () => {
    expect(addingBytes(6.1 * 1024 * 1024, 11.8 * 1024 * 1024)).toBe('6.1 of 11.8 MB')
    expect(addingBytes(640 * 1024, 1.2 * 1024 * 1024)).toBe('640.0 KB of 1.2 MB')
    expect(addingBytes(2 * 1024 * 1024)).toBe('2.0 MB')
    expect(addingBytes()).toBe('')
    expect(addingPercent(52, 100)).toBe(52)
    expect(addingPercent(5)).toBeUndefined()
  })

  it('offers a password manager’s sign-in, another one’s popup, nothing without a popup', () => {
    expect(addedAction({ id: OP, name: '1Password', popup: true })).toBe('Sign in to 1Password')
    expect(addedAction({ id: 'x', name: 'Dark Reader', popup: true })).toBe('Open Dark Reader')
    expect(addedAction({ id: 'x', name: 'Dark Reader', popup: false })).toBeNull()
  })

  it('names an icon by its title and badge, or says it is hidden', () => {
    expect(extensionLabel({ name: '1Password', title: '1Password', badge: { text: '2' }, hidden: false })).toBe('1Password (2)')
    expect(extensionLabel({ name: 'Dark Reader', hidden: false })).toBe('Dark Reader')
    expect(extensionLabel({ name: '1Password', hidden: true })).toBe('1Password, hidden while a chat controls this browser')
  })
})

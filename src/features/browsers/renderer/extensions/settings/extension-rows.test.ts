import { describe, expect, it } from 'vitest'
import type { ExtensionView, IdentityExtension } from '../../../shared'
import { extensionRow, followProgress, recordView, shortPath, switchIntent, withRecord } from './extension-rows'

const HOME = '/Users/sam'
const view = (over: Partial<ExtensionView> = {}): ExtensionView => ({
  id: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa',
  name: '1Password',
  version: '8.11.4',
  source: { kind: 'store' },
  addedAt: 1,
  status: 'on',
  can: [],
  gaps: [],
  popup: true,
  options: true,
  ...over
})
const line = (v: ExtensionView) =>
  extensionRow(v, HOME)
    .line.map((p) => p.text)
    .join(' · ')

describe('a row of an identity’s extensions (4a–4k)', () => {
  it('an extension on: its version, the gaps to open, both switches usable (4a)', () => {
    const row = extensionRow(view({ pinned: true, gaps: [{ what: 'Unlocking with the 1Password app.', why: 'No app link.' }] }), HOME)
    expect(line(view())).toBe('8.11.4')
    expect(row).toMatchObject({ on: true, agents: false, agentsDisabled: false, pinned: true, gaps: '1 feature doesn’t work in Renshi', store: true })
    expect(row.action).toBeUndefined()
  })

  it('off: grey line, agents switch shown off and locked, even when agents may use it (4k)', () => {
    const row = extensionRow(view({ off: true, status: 'off', agents: true, version: '2026.11.0' }), HOME)
    expect(line(view({ off: true, status: 'off', version: '2026.11.0' }))).toBe('2026.11.0 · Off')
    expect(row).toMatchObject({ on: false, agents: false, agentsDisabled: true })
  })

  it('an update that asks for more waits, off, with Review (4k)', () => {
    const v = view({ off: true, status: 'update-waits', pendingUpdate: { version: '4.9.112', asks: ['Read your bookmarks'] } })
    expect(line(v)).toBe('4.9.112 is ready and asks for more: read your bookmarks')
    expect(extensionRow(v, HOME)).toMatchObject({ action: 'review', on: false })
  })

  it('unpacked: its folder from home, Reload, no update check (4k)', () => {
    const v = view({ source: { kind: 'unpacked', path: '/Users/sam/code/react/chrome/build/unpacked' } })
    const row = extensionRow(v, HOME)
    expect(row.line).toEqual([{ text: 'Unpacked' }, { text: '~/code/react/chrome/build/unpacked', path: true }])
    expect(row).toMatchObject({ action: 'reload', store: false })
    expect(extensionRow(view({ source: { kind: 'unpacked', path: '/x' }, status: 'missing' }), HOME).error).toBe('Its folder is gone.')
    expect(extensionRow(view({ status: 'failed', error: 'Its manifest is broken.' }), HOME).error).toBe('Its manifest is broken.')
  })

  it('shortens only paths in the home folder', () => {
    expect(shortPath('/Users/sam', HOME)).toBe('~')
    expect(shortPath('/Users/samantha/x', HOME)).toBe('/Users/samantha/x')
    expect(shortPath('/opt/x', '')).toBe('/opt/x')
  })
})

describe('the list follows settings and progress', () => {
  const record: IdentityExtension = { id: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', name: '1Password', version: '8.11.4', source: { kind: 'store' }, addedAt: 1, granted: [] }

  it('a switch flipped shows before main lists again', () => {
    expect(withRecord(view(), { ...record, off: true })).toMatchObject({ status: 'off', off: true })
    expect(withRecord(view({ status: 'off', off: true }), record)).toMatchObject({ status: 'on', off: undefined })
    expect(withRecord(view(), { ...record, agents: true, pinned: true })).toMatchObject({ agents: true, pinned: true })
    // What main found wrong stays.
    expect(withRecord(view({ status: 'failed' }), record).status).toBe('failed')
    expect(withRecord(view(), undefined)).toEqual(view())
  })

  it('settings alone give a row until main lists it', () => {
    expect(recordView({ ...record, off: true })).toMatchObject({ status: 'off', gaps: [], options: false })
    expect(recordView(record)).not.toHaveProperty('granted')
  })

  it('an adding holds its row until added, canceled or failed', () => {
    const base = { token: 't', identity: 'work', id: 'x', name: 'Dark Reader' }
    let state = followProgress(new Map(), { ...base, phase: 'adding', received: 1, total: 2 })
    expect([...state.adding.keys()]).toEqual(['t'])
    state = followProgress(state.adding, { ...base, phase: 'added', popup: false })
    expect(state.adding.size).toBe(0)
    const failed = followProgress(new Map([['t', { ...base, phase: 'adding' as const }]]), { ...base, phase: 'failed', message: 'The Chrome Web Store did not answer.', retry: true })
    expect(failed).toEqual({ adding: new Map(), error: 'Could not add Dark Reader. The Chrome Web Store did not answer.' })
  })
})

describe('the switches', () => {
  it('asks before agents may use one, never before taking it back (4f, 4g)', () => {
    expect(switchIntent({}, 'agents', true)).toEqual({ kind: 'ask' })
    expect(switchIntent({}, 'agents', false)).toEqual({ kind: 'set', change: { agents: false } })
  })

  it('turns on and off at once, but an extension whose update waits is reviewed first (4k)', () => {
    expect(switchIntent({}, 'on', false)).toEqual({ kind: 'set', change: { off: true } })
    expect(switchIntent({}, 'on', true)).toEqual({ kind: 'set', change: { off: false } })
    expect(switchIntent({ pendingUpdate: { version: '2', asks: [] } }, 'on', true)).toEqual({ kind: 'review' })
  })
})

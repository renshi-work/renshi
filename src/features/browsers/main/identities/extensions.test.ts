import { describe, expect, it } from 'vitest'
import { storeExtensionId, type IdentityExtension } from '../../shared'
import { removeExtension, saveExtension, setExtension } from './extensions'
import type { BrowserSettings } from './types'

const OP = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'
const DR = 'eimadpbcbfnmbkopoojfekhnkhdbieeh'
const ext = (id: string, name: string, more: Partial<IdentityExtension> = {}): IdentityExtension => ({
  id,
  name,
  version: '1.0.0',
  source: { kind: 'store' },
  addedAt: 1,
  granted: ['storage'],
  ...more
})
const settings = (extensions?: IdentityExtension[]): BrowserSettings => ({
  browserIdentities: [{ id: 'work', name: 'Work', createdAt: 0, ...(extensions && { extensions }) }],
  projects: {}
})
const work = (patch: Partial<BrowserSettings>) => patch.browserIdentities?.[0].extensions

describe('an identity’s extensions in settings', () => {
  it('adds one last, and replaces its record on an update', () => {
    const added = work(saveExtension(settings([ext(OP, '1Password')]), 'work', ext(DR, '  Dark   Reader ')))
    expect(added?.map((e) => [e.id, e.name])).toEqual([
      [OP, '1Password'],
      [DR, 'Dark Reader']
    ])
    const updated = work(saveExtension(settings([ext(OP, '1Password'), ext(DR, 'Dark Reader')]), 'work', ext(OP, '1Password', { version: '8.11.4' })))
    expect(updated?.map((e) => e.version)).toEqual(['8.11.4', '1.0.0'])
  })

  it('refuses a record that is no extension', () => {
    expect(() => saveExtension(settings(), 'work', ext('nope', 'X'))).toThrow('"nope" is not an extension id.')
    expect(() => saveExtension(settings(), 'work', ext(OP, ' '))).toThrow('An extension needs a name.')
    expect(() => saveExtension(settings(), 'work', ext(OP, 'X', { source: { kind: 'unpacked', path: '' } }))).toThrow('needs its folder')
    expect(() => saveExtension(settings(), 'gone', ext(OP, 'X'))).toThrow('That browser identity no longer exists.')
    expect(() => saveExtension(settings(), 'work', ext(DR, 'Dark Reader', { pendingUpdate: { version: '2', asks: [] } }))).toThrow('stays off')
  })

  it('sets and clears the user’s switches, leaving the others', () => {
    const on = work(setExtension(settings([ext(OP, '1Password', { pinned: true })]), 'work', OP, { agents: true, off: true }))
    expect(on?.[0]).toMatchObject({ pinned: true, agents: true, off: true })
    const off = work(setExtension(settings(on), 'work', OP, { agents: false, pinned: false }))
    expect(off?.[0]).not.toHaveProperty('agents')
    expect(off?.[0]).not.toHaveProperty('pinned')
    expect(off?.[0].off).toBe(true)
  })

  it('keeps one whose update waits for review turned off', () => {
    const waiting = settings([ext(DR, 'Dark Reader', { off: true, pendingUpdate: { version: '4.9.112', asks: ['bookmarks'] } })])
    expect(() => setExtension(waiting, 'work', DR, { off: false })).toThrow('Review what Dark Reader’s update asks for')
    expect(work(setExtension(waiting, 'work', DR, { pinned: true }))?.[0].pinned).toBe(true)
  })

  it('removes one, leaving no empty list behind', () => {
    expect(work(removeExtension(settings([ext(OP, '1Password')]), 'work', OP))).toBeUndefined()
    expect(removeExtension(settings(), 'work', OP)).toEqual({})
  })
})

describe('storeExtensionId', () => {
  it('reads the id of a store link, old or new, or a bare id', () => {
    expect(storeExtensionId(`chromewebstore.google.com/detail/dark-reader/${DR}`)).toBe(DR)
    expect(storeExtensionId(`https://chromewebstore.google.com/detail/${DR}?hl=en`)).toBe(DR)
    expect(storeExtensionId(`https://chrome.google.com/webstore/detail/1password/${OP}`)).toBe(OP)
    expect(storeExtensionId(` ${OP} `)).toBe(OP)
  })

  it('refuses another site, or a link without an id', () => {
    expect(storeExtensionId(`https://example.com/detail/${DR}`)).toBeNull()
    expect(storeExtensionId('https://chromewebstore.google.com/category/extensions')).toBeNull()
    expect(storeExtensionId('not a link at all')).toBeNull()
  })
})

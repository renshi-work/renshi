import { describe, expect, it } from 'vitest'
import type { BrowserSettings } from './types'
import { createIdentity, deleteIdentity, describeIdentity, openLinksIn, projectIdentities, removeIdentity, useIdentity } from './settings'

const A = '/work/a'
const B = '/work/b'

const base = (): BrowserSettings => ({
  browserIdentities: [
    { id: 'admin', name: 'Admin', createdAt: 0 },
    { id: 'customer', name: 'Customer', createdAt: 0, description: 'A shopper.' }
  ],
  projects: { [A]: { browserIdentities: [{ identity: 'admin' }] }, [B]: {} }
})

const applied = (settings: BrowserSettings, patch: Partial<BrowserSettings>): BrowserSettings => ({ ...settings, ...patch })

describe('browser identities', () => {
  it('gives an identity to a project last, and never twice', () => {
    const settings = applied(base(), useIdentity(base(), A, 'customer'))
    expect(settings.projects[A].browserIdentities).toEqual([{ identity: 'admin' }, { identity: 'customer' }])
    expect(useIdentity(settings, A, 'customer')).toEqual({})
    expect(() => useIdentity(settings, A, 'gone')).toThrow('That identity no longer exists.')
  })

  it('takes an identity from a project, leaving an empty list unset', () => {
    const patch = removeIdentity(base(), A, 'admin')
    expect(patch.projects?.[A].browserIdentities).toBeUndefined()
    expect(patch.browserIdentities).toBeUndefined()
  })

  it('describes an identity in every project: trimmed, and an empty text removes it', () => {
    let settings = applied(base(), describeIdentity(base(), 'admin', '  Shop admin.  '))
    expect(settings.browserIdentities[0].description).toBe('Shop admin.')
    expect(projectIdentities(settings, A)).toEqual([{ identity: 'admin', name: 'Admin', description: 'Shop admin.' }])
    settings = applied(settings, describeIdentity(settings, 'admin', '  '))
    expect(settings.browserIdentities[0]).not.toHaveProperty('description')
    expect(() => describeIdentity(settings, 'gone', 'x')).toThrow('That identity no longer exists.')
  })

  it('creates by an existing name by reusing that identity, giving it and setting its description', () => {
    const patch = createIdentity(base(), ' customer ', B, 'Signed in as a buyer.')
    expect(patch.browserIdentities).toHaveLength(2)
    expect(patch.browserIdentities?.[1]).toMatchObject({ id: 'customer', description: 'Signed in as a buyer.' })
    expect(patch.projects?.[B].browserIdentities).toEqual([{ identity: 'customer' }])
    // No description given: the identity keeps its own.
    expect(createIdentity(base(), 'Customer', B).browserIdentities?.[1].description).toBe('A shopper.')
  })

  it('creates a new identity with no project', () => {
    const patch = createIdentity(base(), 'Root')
    expect(patch.browserIdentities?.map((i) => i.name)).toEqual(['Admin', 'Customer', 'Root'])
    expect(patch.projects).toBeUndefined()
  })

  it('opens links where the user picks, an identity only while it exists', () => {
    expect(openLinksIn(base(), { kind: 'identity', identity: 'admin' })).toEqual({ linksOpenIn: { kind: 'identity', identity: 'admin' } })
    expect(openLinksIn(base(), { kind: 'main' })).toEqual({ linksOpenIn: { kind: 'main' } })
    expect(() => openLinksIn(base(), { kind: 'identity', identity: 'gone' })).toThrow('That identity no longer exists.')
    expect(() => openLinksIn(base(), { kind: 'chrome' } as never)).toThrow('Links open in')
  })

  it('sends links to a Private browser once their identity is deleted, says which until the user picks again', () => {
    const settings = applied(base(), openLinksIn(base(), { kind: 'identity', identity: 'admin' }))
    expect(deleteIdentity(settings, 'customer')).not.toHaveProperty('linksOpenIn')
    const after = applied(settings, deleteIdentity(settings, 'admin'))
    expect(after.linksOpenIn).toEqual({ kind: 'private', deleted: 'Admin' })
    expect(deleteIdentity(after, 'customer')).not.toHaveProperty('linksOpenIn')
    // Private picked again: the user's own choice now.
    expect(openLinksIn(after, { kind: 'private', deleted: 'Admin' })).toEqual({ linksOpenIn: { kind: 'private' } })
  })

  it('deletes an identity from the app and every project', () => {
    const settings = applied(base(), useIdentity(base(), B, 'admin'))
    const patch = deleteIdentity(settings, 'admin')
    expect(patch.browserIdentities?.map((i) => i.id)).toEqual(['customer'])
    expect(patch.projects?.[A].browserIdentities).toBeUndefined()
    expect(patch.projects?.[B].browserIdentities).toBeUndefined()
  })
})

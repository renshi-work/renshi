import { describe, expect, it } from 'vitest'
import type { SiteView } from '../../shared'
import { deleteIdentity } from './settings'
import { addSiteView, removeSiteView, renameSiteView } from './site-views'
import type { BrowserSettings } from './types'

const A = '/work/a'
const B = '/work/b'

const inbox: SiteView = { id: 'v1', identity: 'admin', url: 'https://mail.test/inbox', name: 'Tidemail' }
const orders: SiteView = { id: 'v2', identity: 'customer', url: 'https://shop.test/orders', name: 'Orders' }

const settings = (a: SiteView[] = [], b: SiteView[] = []): BrowserSettings => ({
  browserIdentities: [
    { id: 'admin', name: 'Admin', createdAt: 0 },
    { id: 'customer', name: 'Customer', createdAt: 0 }
  ],
  projects: { [A]: { browserIdentities: [{ identity: 'admin' }], ...(a.length && { siteViews: a }) }, [B]: { ...(b.length && { siteViews: b }) } }
})
const views = (patch: Partial<BrowserSettings>, project = A) => patch.projects?.[project].siteViews

describe('site views', () => {
  it('adds a view last, its address checked like a bookmark’s, its title as its name', () => {
    const added = views(addSiteView(settings([inbox]), A, { identity: 'customer', url: ' https://me:pw@shop.test/orders ', name: '  Your   orders ' }))
    expect(added).toEqual([inbox, { id: expect.any(String), identity: 'customer', url: 'https://shop.test/orders', name: 'Your orders' }])
    expect(() => addSiteView(settings(), A, { identity: 'admin', url: 'file:///etc', name: 'x' })).toThrow('A view opens an http or https address.')
    expect(() => addSiteView(settings(), A, { identity: 'admin', url: ' ', name: 'x' })).toThrow('Give the view an address.')
  })

  it('names a view after its site when the page has no title, cutting a long one to 40 characters', () => {
    expect(views(addSiteView(settings(), A, { identity: 'admin', url: 'mail.test/inbox', name: '' }))?.[0].name).toBe('mail.test')
    expect(views(addSiteView(settings(), A, { identity: 'admin', url: 'mail.test', name: 'x'.repeat(60) }))?.[0].name).toHaveLength(40)
  })

  it('keeps a small favicon data URL and drops anything else', () => {
    const icon = 'data:image/png;base64,AAAA'
    expect(views(addSiteView(settings(), A, { identity: 'admin', url: 'mail.test', name: 'Mail', favicon: icon }))?.[0].favicon).toBe(icon)
    expect(views(addSiteView(settings(), A, { identity: 'admin', url: 'mail.test', name: 'Mail', favicon: 'https://mail.test/favicon.ico' }))?.[0]).not.toHaveProperty('favicon')
    expect(views(addSiteView(settings(), A, { identity: 'admin', url: 'mail.test', name: 'Mail', favicon: `data:image/png;base64,${'A'.repeat(70_000)}` }))?.[0]).not.toHaveProperty('favicon')
  })

  it('keeps one view of a page on an identity (its address up to the hash), and refuses a gone identity', () => {
    expect(() => addSiteView(settings([inbox]), A, { identity: 'admin', url: 'https://mail.test/inbox#unread', name: 'Again' })).toThrow(
      'This page is already a view of the project.'
    )
    expect(views(addSiteView(settings([inbox]), A, { identity: 'customer', url: inbox.url, name: 'Theirs' }))).toHaveLength(2)
    expect(() => addSiteView(settings(), A, { identity: 'gone', url: 'mail.test', name: 'Mail' })).toThrow('That identity no longer exists.')
  })

  it('puts a removed view back under its own id (Undo)', () => {
    const removed = { ...settings([inbox]), ...removeSiteView(settings([inbox]), A, 'v1') }
    expect(views(removed)).toBeUndefined()
    expect(views(addSiteView(removed, A, inbox))).toEqual([inbox])
    expect(() => addSiteView(settings([inbox]), A, { ...orders, id: 'v1' })).toThrow('That view is already in the project.')
  })

  it('puts it back at its place', () => {
    const third: SiteView = { id: 'v3', identity: 'admin', url: 'https://mail.test/sent', name: 'Sent' }
    const removed = { ...settings([inbox, orders, third]), ...removeSiteView(settings([inbox, orders, third]), A, 'v2') }
    expect(views(addSiteView(removed, A, orders, 1))).toEqual([inbox, orders, third])
    expect(views(addSiteView(removed, A, orders, 99))).toEqual([inbox, third, orders])
  })

  it('renames and removes a view of the project, refusing one it does not have', () => {
    expect(views(renameSiteView(settings([inbox, orders]), A, 'v2', '  My   orders '))).toEqual([inbox, { ...orders, name: 'My orders' }])
    expect(() => renameSiteView(settings([inbox]), A, 'v1', ' ')).toThrow('Give the view a name.')
    expect(() => renameSiteView(settings([inbox]), A, 'v1', 'x'.repeat(41))).toThrow('Keep the name under 40 characters.')
    expect(() => renameSiteView(settings([inbox]), B, 'v1', 'Mail')).toThrow('That view no longer exists.')
    expect(views(removeSiteView(settings([inbox, orders]), A, 'v1'))).toEqual([orders])
    expect(() => removeSiteView(settings([inbox]), A, 'v2')).toThrow('That view no longer exists.')
  })

  it('drops the views on an identity from every project when it is deleted', () => {
    const patch = deleteIdentity(settings([inbox, orders], [{ ...inbox, id: 'v3' }]), 'admin')
    expect(views(patch, A)).toEqual([orders])
    expect(views(patch, B)).toBeUndefined()
  })
})

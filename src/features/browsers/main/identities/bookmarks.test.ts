import { describe, expect, it } from 'vitest'
import { PRIVATE_BOOKMARKS, type Bookmark } from '../../shared'
import { checkBookmarkUrl, mergeBookmarks, moveBookmark, removeBookmark, setBookmark } from './bookmarks'
import type { BrowserSettings } from './types'

const settings = (bookmarks: Bookmark[] = [], privateBookmarks?: Bookmark[]): BrowserSettings => ({
  browserIdentities: [{ id: 'admin', name: 'Admin', createdAt: 0, ...(bookmarks.length && { bookmarks }) }],
  privateBookmarks,
  projects: {}
})
const mail: Bookmark = { id: 'm', name: 'Mailbox', url: 'https://mail.test/' }
const shop: Bookmark = { id: 's', name: 'Shop', url: 'https://shop.test/' }
const admin = (patch: Partial<BrowserSettings>) => patch.browserIdentities?.[0].bookmarks

describe('bookmarks', () => {
  it('keeps an address with a scheme and without a user name or password', () => {
    expect(checkBookmarkUrl(' shop.test/orders ')).toBe('https://shop.test/orders')
    expect(checkBookmarkUrl('localhost:3000')).toBe('http://localhost:3000/')
    expect(checkBookmarkUrl('https://me:pw@shop.test/')).toBe('https://shop.test/')
    expect(() => checkBookmarkUrl('file:///etc')).toThrow('A bookmark opens an http or https address.')
    expect(() => checkBookmarkUrl('')).toThrow('Give the bookmark an address.')
  })

  it('adds one to an identity or to the Private browsers, named after its site when no name is given', () => {
    const added = admin(setBookmark(settings(), 'admin', { url: 'shop.test', description: ' The shop ' }))
    expect(added).toEqual([{ id: expect.any(String), name: 'shop.test', url: 'https://shop.test/', description: 'The shop' }])
    expect(setBookmark(settings(), PRIVATE_BOOKMARKS, { name: 'Mail', url: 'mail.test' })).toEqual({
      privateBookmarks: [{ id: expect.any(String), name: 'Mail', url: 'https://mail.test/' }]
    })
    expect(() => setBookmark(settings(), 'gone', { url: 'shop.test' })).toThrow('That browser identity no longer exists.')
  })

  it('changes one found by its name, and drops its description when given an empty one', () => {
    const before = settings([{ ...mail, description: 'Codes' }])
    expect(admin(setBookmark(before, 'admin', { name: 'mailbox', url: 'mail.test/inbox', description: '' }))).toEqual([
      { id: 'm', name: 'mailbox', url: 'https://mail.test/inbox' }
    ])
  })

  it('removes and moves them, leaving no empty list behind', () => {
    expect(admin(removeBookmark(settings([mail]), 'admin', 'm'))).toBeUndefined()
    expect(() => removeBookmark(settings([mail]), 'admin', 'x')).toThrow('That bookmark no longer exists.')
    expect(admin(moveBookmark(settings([mail, shop]), 'admin', 's', 'm', 'before'))).toEqual([shop, mail])
    expect(moveBookmark(settings([mail, shop]), 'admin', 's', 's', 'after')).toEqual({})
  })
})

describe('bookmarks brought over (Import from Chrome)', () => {
  it('adds the new ones last, skipping an address already there or twice, and one that is not http(s)', () => {
    const merged = admin(
      mergeBookmarks(settings([mail]), 'admin', [
        { name: 'Mail again', url: 'https://mail.test/' },
        { name: '  Deals  ', url: 'https://me:pw@crm.test/deals', description: 'Work › Clients' },
        { name: 'Deals twice', url: 'crm.test/deals' },
        { name: 'Script', url: 'javascript:alert(1)' },
        { name: '', url: 'https://wiki.test/' }
      ])
    )
    expect(merged).toEqual([
      mail,
      { id: expect.any(String), name: 'Deals', url: 'https://crm.test/deals', description: 'Work › Clients' },
      { id: expect.any(String), name: 'wiki.test', url: 'https://wiki.test/' }
    ])
  })

  it('changes nothing when all are there already, and refuses an identity that is gone', () => {
    expect(mergeBookmarks(settings([mail, shop]), 'admin', [{ name: 'Shop', url: 'https://shop.test/' }])).toEqual({})
    expect(() => mergeBookmarks(settings(), 'gone', [])).toThrow('That browser identity no longer exists.')
  })
})

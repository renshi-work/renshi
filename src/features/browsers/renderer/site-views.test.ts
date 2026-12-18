import { describe, expect, it } from 'vitest'
import type { BrowserId } from '../../../shared/core/ids'
import type { SiteView } from '../shared'
import {
  clearSiteViewNotice,
  isWebPage,
  listedSiteViews,
  noteSiteView,
  pageViewName,
  readSiteViewNotice,
  samePage,
  siteViewNoticeText,
  siteViewOffer
} from './site-views'

const inbox: SiteView = { id: 'v1', identity: 'work', url: 'https://tidemail.example/mail/inbox', name: 'Tidemail' }
const wiki: SiteView = { id: 'v2', identity: 'gone', url: 'https://wiki.example/', name: 'Quayside Wiki' }

describe('siteViewOffer', () => {
  it('offers Add as a view on a web page of an identity browser', () => {
    expect(siteViewOffer({ identity: 'work', url: 'https://tidemail.example/mail/sent', views: [inbox] })).toEqual({ kind: 'add' })
    expect(siteViewOffer({ identity: 'work', url: 'http://localhost:3000/', views: undefined })).toEqual({ kind: 'add' })
  })

  it('offers Remove view on a page the project has as a view on that identity, up to its hash', () => {
    expect(siteViewOffer({ identity: 'work', url: 'https://tidemail.example/mail/inbox#unread', views: [inbox] })).toEqual({ kind: 'remove', view: inbox })
    expect(siteViewOffer({ identity: 'home', url: inbox.url, views: [inbox] })).toEqual({ kind: 'add' })
  })

  it('offers nothing in a Private browser, or off the web (a new tab, a file, an error page)', () => {
    expect(siteViewOffer({ url: inbox.url, views: [inbox] })).toEqual({ kind: 'none' })
    for (const url of ['', 'about:blank', 'file:///tmp/a.html', 'chrome-error://chromewebdata/']) expect(siteViewOffer({ identity: 'work', url, views: [] })).toEqual({ kind: 'none' })
    expect(isWebPage('HTTPS://A.TEST')).toBe(true)
  })
})

describe('pageViewName', () => {
  it('is the page’s title, else its site, 40 characters at most', () => {
    expect(pageViewName('  Inbox (3)   ·  Tidemail ', inbox.url)).toBe('Inbox (3) · Tidemail')
    expect(pageViewName('', 'https://tidemail.example:8443/mail')).toBe('tidemail.example:8443')
    expect(pageViewName('x'.repeat(60), inbox.url)).toHaveLength(40)
  })
})

describe('listedSiteViews', () => {
  it('lists the project’s views in order, leaving out one whose identity is gone', () => {
    const settings = { browserIdentities: [{ id: 'work', name: 'Work', createdAt: 0 }], projects: { '/p': { siteViews: [wiki, inbox] } } }
    expect(listedSiteViews(settings, '/p')).toEqual([inbox])
    expect(listedSiteViews(settings, '/other')).toEqual([])
  })
})

describe('siteViewNoticeText', () => {
  const words = (t: { before: string; name: string; after: string }) => `${t.before}[${t.name}]${t.after}`
  it('says where the view is and how it opens, shorter in a narrow panel', () => {
    expect(words(siteViewNoticeText({ kind: 'added', view: inbox }, { projectName: 'harbour-ops', identityName: 'Work', compact: false }))).toBe(
      'Added [Tidemail] as a view in harbour-ops. Open it from the workspace’s + menu: it starts a browser on Work, on this page.'
    )
    expect(words(siteViewNoticeText({ kind: 'added', view: inbox }, { projectName: 'harbour-ops', compact: true }))).toBe('Added [Tidemail] as a view in harbour-ops.')
  })

  it('says which view was removed', () => {
    expect(words(siteViewNoticeText({ kind: 'removed', view: inbox }, { projectName: 'harbour-ops', compact: false }))).toBe('Removed the view [Tidemail] from harbour-ops.')
  })
})

describe('the row’s notice', () => {
  it('is kept per browser until cleared, and follows the page up to its hash', () => {
    const b1 = 'b1' as BrowserId
    noteSiteView(b1, { kind: 'added', view: inbox, project: '/p', url: inbox.url })
    expect(readSiteViewNotice(b1)?.view).toBe(inbox)
    expect(readSiteViewNotice('b2' as BrowserId)).toBeUndefined()
    clearSiteViewNotice(b1)
    expect(readSiteViewNotice(b1)).toBeUndefined()
    expect(samePage(`${inbox.url}#x`, inbox.url)).toBe(true)
    expect(samePage(inbox.url, 'https://tidemail.example/mail/sent')).toBe(false)
  })
})

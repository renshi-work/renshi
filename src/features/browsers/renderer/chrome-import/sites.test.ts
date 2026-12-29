import { describe, expect, it } from 'vitest'
import type { ChromeProfileContents, ImportSite } from '../../shared'
import {
  anythingPicked,
  defaultKinds,
  defaultTicks,
  moreWords,
  nameTaken,
  pickedSites,
  shownGoogle,
  shownSites,
  shownState,
  signInsNote,
  tickShown,
  tickSite
} from './sites'

const site = (host: string, extra: Partial<ImportSite> = {}): ImportSite => ({ host, lastVisit: 1, cookies: 3, ...extra })

function contents(over: Partial<ChromeProfileContents> = {}): ChromeProfileContents {
  return {
    profile: { browser: 'chrome', dir: 'Default', name: 'Anouar', initial: 'A', counts: { sites: 4, bookmarks: 10, pages: 100, extensions: 1 } },
    sites: [site('github.com'), site('linear.app'), site('vercel.com'), site('linkedin.com')],
    more: [site('ads.doubleclick.net', { lastVisit: undefined }), site('cdn.segment.com', { lastVisit: undefined })],
    google: ['google.com', 'mail.google.com', 'youtube.com'],
    bookmarks: 10,
    pages: 100,
    extensions: [{ id: 'a', name: 'Dark Reader', fromStore: true }],
    ...over
  }
}

const hosts = (sites: ImportSite[]) => sites.map((s) => s.host)

describe('the sign-ins list', () => {
  it('ticks every site in the history at first, none of the others, never Google', () => {
    const c = contents({ sites: [...contents().sites, site('accounts.google.com')] })
    expect([...defaultTicks(c)]).toEqual(['github.com', 'linear.app', 'vercel.com', 'linkedin.com'])
  })

  it('on Bring over again ticks the new sites and leaves those already here', () => {
    const c = contents({
      sites: [site('app.retool.com', { fresh: true }), site('github.com', { already: true }), site('linear.app', { already: true }), site('notion.so')],
      again: { since: Date.UTC(2026, 11, 25), bookmarks: 37, pages: 812, extensions: [] }
    })
    // notion.so: last visited before the last import and not brought then: neither new nor here, so not ticked.
    expect([...defaultTicks(c)]).toEqual(['app.retool.com'])
    expect(signInsNote(c)).toBe('1 new since 25 December, 2 already here')
  })

  it('filters the rows by the search, keeping hidden rows’ ticks; All and None act on what is shown', () => {
    const c = contents()
    const shown = shownSites(c, ' LIN ', false)
    expect(hosts(shown)).toEqual(['linear.app', 'linkedin.com'])
    const none = tickShown(defaultTicks(c), shown, false)
    expect([...none]).toEqual(['github.com', 'vercel.com'])
    expect(shownState(none, shown)).toBe(false)
    expect(shownState(none, shownSites(c, '', false))).toBe('indeterminate')
    const all = tickShown(none, shown, true)
    expect(shownState(all, shown)).toBe(true)
    expect(all.size).toBe(4)
  })

  it('shows the sites with no visit only after Show more, unticked', () => {
    const c = contents()
    expect(hosts(shownSites(c, '', false))).not.toContain('cdn.segment.com')
    expect(hosts(shownSites(c, '', true)).slice(-2)).toEqual(['ads.doubleclick.net', 'cdn.segment.com'])
    expect(defaultTicks(c).has('cdn.segment.com')).toBe(false)
    expect(moreWords(c, false)).toBe('Show 2 more sites with a cookie but no visit in the history')
  })

  it('keeps Google at the end while the search leaves any of its hosts', () => {
    expect(shownGoogle(contents(), '')).toHaveLength(3)
    expect(shownGoogle(contents(), 'mail')).toEqual(['mail.google.com'])
    expect(shownGoogle(contents(), 'lin')).toEqual([])
  })

  it('sends only the ticked hosts the profile offers, never a Google one', () => {
    const c = contents()
    const ticked = tickSite(tickSite(defaultTicks(c), 'cdn.segment.com', true), 'google.com', true)
    expect(pickedSites(c, tickSite(ticked, 'github.com', false))).toEqual(['linear.app', 'vercel.com', 'linkedin.com', 'cdn.segment.com'])
  })

  it('says how many sites the history has', () => {
    expect(signInsNote(contents())).toBe('4 sites in Anouar’s history')
  })
})

describe('the kinds and Import', () => {
  it('ticks each kind there is something of', () => {
    expect(defaultKinds(contents())).toEqual({ bookmarks: true, history: true, extensions: true })
    expect(defaultKinds(contents({ bookmarks: 0, extensions: [{ id: 'l', name: 'Loom', fromStore: false }] }))).toEqual({
      bookmarks: false,
      history: true,
      extensions: false
    })
  })

  it('turns Import off when nothing is picked (3h)', () => {
    const off = { bookmarks: false, history: false, extensions: false }
    expect(anythingPicked([], off)).toBe(false)
    expect(anythingPicked(['github.com'], off)).toBe(true)
    expect(anythingPicked([], { ...off, history: true })).toBe(true)
  })

  it('refuses a name an identity has, whatever its case and spaces', () => {
    const identities = [{ name: 'Work' }, { name: 'Personal' }]
    expect(nameTaken('  work ', identities)).toBe('An identity named “Work” exists: pick it under An identity that exists.')
    expect(nameTaken('Anouar', identities)).toBeNull()
    expect(nameTaken('', identities)).toBeNull()
  })
})

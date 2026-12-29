import { describe, expect, it } from 'vitest'
import { cookieKeysFor, groupSites, isSiteCookie, siteOf } from './sites'

describe('sites', () => {
  it('drops www. and a leading dot', () => {
    expect(siteOf('WWW.Example.org')).toBe('example.org')
    expect(siteOf('.github.com')).toBe('github.com')
  })

  it('gives the host_keys a site’s cookies come from: its host, its www. host, and the domains above', () => {
    expect(cookieKeysFor('app.posthog.com').sort()).toEqual(
      ['.app.posthog.com', '.com', '.posthog.com', '.www.app.posthog.com', 'app.posthog.com', 'www.app.posthog.com'].sort()
    )
  })

  it('takes a site’s own cookies, host-only or domain, its www. host’s too, never a sibling’s or a parent domain’s', () => {
    for (const domain of ['github.com', '.github.com', 'www.github.com', '.www.github.com', 'GitHub.com']) expect(isSiteCookie({ domain }, 'github.com')).toBe(true)
    for (const domain of ['gist.github.com', '.gist.github.com', 'notgithub.com', '.com', undefined]) expect(isSiteCookie({ domain }, 'github.com')).toBe(false)
    expect(isSiteCookie({ domain: '.posthog.com' }, 'app.posthog.com')).toBe(false)
    expect(isSiteCookie({ domain: 'www.app.posthog.com' }, 'app.posthog.com')).toBe(true)
  })

  it('offers visited sites with cookies newest first, the cookie-only ones behind, Google apart', () => {
    const visited = new Map([
      ['www.example.org', 200],
      ['github.com', 300],
      ['gist.github.com', 100],
      ['news.example', 400],
      ['mail.google.com', 500]
    ])
    const cookies = new Map([
      ['.github.com', 2],
      ['github.com', 1],
      ['www.example.org', 3],
      ['.doubleclick.net', 4],
      ['tracker.io', 1],
      ['.google.com', 5],
      ['www.youtube.com', 1]
    ])
    const groups = groupSites(visited, cookies)
    expect(groups.sites).toEqual([
      { host: 'github.com', lastVisit: 300, cookies: 3 },
      { host: 'example.org', lastVisit: 200, cookies: 3 },
      // A domain cookie of github.com is sent to gist.github.com too.
      { host: 'gist.github.com', lastVisit: 100, cookies: 2 }
    ])
    expect(groups.more).toEqual([
      { host: 'doubleclick.net', cookies: 4 },
      { host: 'tracker.io', cookies: 1 }
    ])
    expect(groups.google).toEqual(['mail.google.com', 'youtube.com'])
  })
})

import { describe, expect, it } from 'vitest'
import { pageSites } from './page-csp'
import { siteName, siteNames } from './sites'

describe('siteName', () => {
  it("names a subdomain's site", () => {
    for (const [host, name] of [['bytescale.mobbin.com', 'mobbin.com'], ['mobbin.com', 'mobbin.com'], ['*.mobbin.com', 'mobbin.com'], ['a.b.bbc.co.uk', 'bbc.co.uk'], ['cdn.jsdelivr.net', 'jsdelivr.net']]) {
      expect(siteName(host), host).toBe(name)
    }
  })

  it('never shortens a name to one that belongs to anyone', () => {
    for (const host of ['evil.github.io', 'evil.vercel.app', 'evil.pages.dev', 'd111.cloudfront.net', 'co.uk', 'github.io', '*.github.io']) expect(siteName(host), host).toBe(host)
    expect(siteName('a.evil.github.io')).toBe('evil.github.io')
  })

  it('shows the whole host when the list does not know its ending', () => {
    for (const host of ['design.acme-corp.example', '*.acme-corp.example']) expect(siteName(host), host).toBe(host)
  })
})

describe('siteNames', () => {
  it('groups what Mobbin declares', () => {
    expect(siteNames(pageSites({ resourceDomains: ['https://bytescale.mobbin.com', 'https://mobbin.com'] }))).toEqual(['mobbin.com'])
  })

  it('lists every kind of site a page may reach, once each, and none that was dropped', () => {
    const sites = pageSites({
      resourceDomains: ['https://static.figma.com', 'https://fonts.gstatic.com:8443'],
      connectDomains: ['wss://live.figma.com', 'https://evil.github.io', 'https://localhost'],
      frameDomains: ['https://www.youtube.com'],
      baseUriDomains: ['https://cdn.jsdelivr.net']
    })
    expect(siteNames(sites)).toEqual(['figma.com', 'gstatic.com', 'evil.github.io', 'youtube.com', 'jsdelivr.net'])
    expect(siteNames(pageSites(undefined))).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { frameRules, schemeOrigin, type FrameKind, type FrameNavigation } from './frame-kinds'

// Two made-up kinds: one registration each, and the rules below hold between them.
const notes: FrameKind = {
  scheme: 'test-notes',
  privileges: { standard: true },
  isFrameHost: (host) => /^n\d$/.test(host),
  permissions: new Set(['fullscreen']),
  movesWithinOrigin: true
}
/** An untrusted one: no permission, only the load Renshi starts. */
const guest: FrameKind = {
  scheme: 'test-guest',
  privileges: { standard: true },
  isFrameHost: (host) => host.startsWith('g'),
  permissions: new Set(),
  movesWithinOrigin: false
}
const rules = frameRules([notes, guest])
const nav = (n: Partial<FrameNavigation>) => rules.navigationAllowed({ url: '', isMainFrame: false, byMainFrame: false, ...n })
/** A page at `from` sending its own frame to `url`. */
const moves = (from: string, url: string) => nav({ url, frameUrl: from, initiatorUrl: from })

const N1 = 'test-notes://n1/page'
const N2 = 'test-notes://n2/page'
const G1 = 'test-guest://g1/page'
const G2 = 'test-guest://g2/page'
const ARTIFACT = 'renshi-artifact://file/s/a/page.html'
const PAGES = [N1, N2, G1, G2]
/** On a kind's scheme, but no frame of it: another host, none, a `blob:` a page made. */
const UNKNOWN = ['test-notes://files/x', 'test-notes:x', 'test-guest://', 'TEST-GUEST://other/', 'blob:test-notes://n1/0b5c']

describe('frameRules: navigations', () => {
  it("loads a kind's page for Renshi's document only", () => {
    for (const page of PAGES) {
      expect(nav({ url: page, frameUrl: 'about:blank', byMainFrame: true }), page).toBe(true)
      for (const initiatorUrl of [undefined, 'about:blank', ARTIFACT, 'https://example.com/', ...PAGES]) {
        expect(nav({ url: page, frameUrl: 'about:blank', initiatorUrl }), `${page} by ${initiatorUrl}`).toBe(false)
      }
      expect(moves(ARTIFACT, page), page).toBe(false)
    }
  })

  it('never lets a page onto another page, the web, a file or an artifact', () => {
    for (const from of PAGES) {
      for (const to of [...PAGES.filter((page) => page !== from), ARTIFACT, 'https://example.com/', 'file:///etc/passwd', 'about:blank']) {
        expect(moves(from, to), `${from} → ${to}`).toBe(false)
      }
    }
  })

  it("never lets a page move another frame, whatever it shows, nor a frame of no kind move a kind's", () => {
    for (const initiatorUrl of PAGES) {
      for (const frameUrl of [...PAGES.filter((page) => page !== initiatorUrl), ARTIFACT, 'about:blank']) {
        for (const url of [initiatorUrl, frameUrl, 'https://example.com/']) {
          expect(nav({ url, frameUrl, initiatorUrl }), `${initiatorUrl} sends ${frameUrl} to ${url}`).toBe(false)
        }
      }
      expect(nav({ url: initiatorUrl, frameUrl: initiatorUrl, initiatorUrl: ARTIFACT })).toBe(false)
      expect(nav({ url: initiatorUrl, frameUrl: initiatorUrl })).toBe(false)
    }
  })

  it('lets a page move within its own origin when its kind does', () => {
    expect(moves(N1, 'test-notes://N1/other?x=1')).toBe(true)
    expect(moves(G1, G1)).toBe(false)
    expect(moves(G1, 'test-guest://g1/other')).toBe(false)
  })

  it("refuses an address its kind does not know, even from Renshi's document", () => {
    for (const url of UNKNOWN) {
      expect(nav({ url, frameUrl: 'about:blank', byMainFrame: true }), url).toBe(false)
      expect(nav({ url, isMainFrame: true }), url).toBe(false)
      for (const from of [N1, G1, ARTIFACT]) expect(moves(from, url), `${from} → ${url}`).toBe(false)
      // A frame found there anyway: it goes nowhere, but where Renshi's document puts it.
      expect(moves(url, url), url).toBe(false)
      expect(moves(url, 'https://example.com/'), url).toBe(false)
      expect(nav({ url: N1, frameUrl: url, byMainFrame: true }), url).toBe(true)
    }
  })

  it('leaves the frames of no kind and the main frame as they are', () => {
    expect(moves(ARTIFACT, 'renshi-artifact://file/s/a/other.html')).toBe(true)
    expect(moves(ARTIFACT, 'https://example.com/')).toBe(true)
    expect(moves(ARTIFACT, 'test-notes-too://n1/')).toBe(true)
    expect(nav({ url: 'https://example.com/', isMainFrame: true })).toBe(true)
  })
})

describe('frameRules: permissions', () => {
  it('gives a page what its kind names and nothing else', () => {
    expect(rules.permissionAllowed('fullscreen', 'test-notes://n1/', N1)).toBe(true)
    for (const p of ['media', 'notifications', 'openExternal', 'a-permission-of-tomorrow']) expect(rules.permissionAllowed(p, N1), p).toBe(false)
    expect(rules.permissionAllowed('fullscreen', G1)).toBe(false)
  })

  it('gives an address its kind does not know nothing, in either place', () => {
    for (const url of UNKNOWN) {
      expect(rules.permissionAllowed('fullscreen', url), url).toBe(false)
      expect(rules.permissionAllowed('fullscreen', 'file:///', url), url).toBe(false)
    }
  })

  it('needs every kind named by a request to allow it', () => {
    expect(rules.permissionAllowed('fullscreen', 'null', N1)).toBe(true)
    expect(rules.permissionAllowed('fullscreen', N1, G1)).toBe(false)
  })

  it("leaves everyone else Electron's own answers", () => {
    for (const url of ['file:///app/index.html', ARTIFACT, undefined]) {
      expect(rules.permissionAllowed('media', url)).toBe(true)
      expect(rules.permissionAllowed('deprecated-sync-clipboard-read', url)).toBe(false)
    }
  })
})

describe('schemeOrigin', () => {
  it('reads an origin as Chromium would, on that scheme only', () => {
    expect(schemeOrigin('test-notes', 'Test-Notes://N1/Page?x')).toBe('test-notes://n1')
    for (const url of [undefined, '', 'test-notes:', 'test-notes:x', 'test-notes-too://n1/', 'blob:test-notes://n1/x']) expect(schemeOrigin('test-notes', url)).toBeUndefined()
  })
})

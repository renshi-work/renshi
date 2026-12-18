import { describe, expect, it } from 'vitest'
import { pageCsp, pageSites, siteSource } from './page-csp'

const both = ['https', 'wss'] as const
const directives = (csp: string) => Object.fromEntries(csp.split('; ').map((part) => [part.split(' ')[0], part.split(' ').slice(1)]))

/** Nothing here may reach the header, whole or in part. */
const HOSTILE: unknown[] = [
  '*', 'https:', 'wss:', 'https://', 'https://*', '*.mobbin.com', 'mobbin.com', '//mobbin.com', 'data:', 'blob:', "'self'", "'unsafe-eval'", "'unsafe-inline'", "'none'",
  'http://mobbin.com', 'ws://mobbin.com', 'ftp://mobbin.com', 'file:///etc/passwd', 'javascript:alert(1)', 'renshi-app://x.apps.renshi', 'renshi-artifact://file',
  // Breaking out of the list, the directive, the header.
  'https://a.com https://b.com', 'https://a.com;script-src *', "https://a.com 'unsafe-eval'", 'https://a.com,https://b.com', 'https://a.com\nx: y', 'https://a.com\r\nset-cookie: a=b', 'https://a.com\n', ' https://a.com', 'https://a.com\t', 'https://a.com\u0000', 'https://a.com ', 'https://"a.com', "https://a'.com",
  // More than an origin.
  'https://a.com/path', 'https://a.com//', 'https://a.com?x', 'https://a.com#x', 'https://user@a.com', 'https://user:pass@a.com', 'https://a.com:443@evil.com', 'https://a.com\\@evil.com', 'https://a.com:', 'https://a.com:0', 'https://a.com:65536', 'https://a.com:*', 'https://a.com:99999999999',
  // Wildcards anywhere but first, or over everyone.
  'https://a.*.com', 'https://a*.com', 'https://**.a.com', 'https://*.*.a.com', 'https://*a.com', 'https://*.com', 'https://*.co.uk',
  // This computer and its network, and addresses without a name.
  'https://localhost', 'https://localhost:3000', 'https://app.localhost', 'https://nas.local', 'https://db.internal', 'https://printer.lan', 'https://x.home.arpa', 'https://x.onion', 'https://intranet',
  'https://127.0.0.1', 'https://192.168.1.1', 'https://8.8.8.8', 'https://2130706433', 'https://0x7f.1', 'https://127.1', 'https://0x7f.0.0.0x1', 'https://[::1]', 'https://[fe80::1]', 'https://a.1',
  // Not a name.
  'https://a..com', 'https://.a.com', 'https://a.com.', 'https://-a.com', 'https://a-.com', 'https://a_b.com', 'https://ünï.com', 'https://a。com', `https://${'a'.repeat(64)}.com`, `https://${'a.'.repeat(150)}com`,
  '', null, undefined, 1, {}, ['https://a.com'], { toString: () => 'https://a.com' }
]

describe('siteSource', () => {
  it('keeps an origin, and the sites under one, as a CSP writes them', () => {
    for (const [from, to = from] of [
      ['https://mobbin.com'], ['https://bytescale.mobbin.com'], ['https://*.mobbin.com'], ['wss://live.mobbin.com'], ['https://mobbin.com:8443'], ['https://a.github.io'], ['https://*.github.io'],
      ['https://mobbin.com/', 'https://mobbin.com'], ['HTTPS://Mobbin.COM', 'https://mobbin.com'], ['https://mobbin.com:0443', 'https://mobbin.com:443'], ['https://xn--bcher-kva.example']
    ]) expect(siteSource(from, both), from).toBe(to)
  })

  it('drops anything else whole, never repairs it', () => {
    for (const value of HOSTILE) expect(siteSource(value, both), JSON.stringify(value)).toBeUndefined()
  })

  it('takes wss only where asked', () => {
    expect(siteSource('wss://a.com', ['https'])).toBeUndefined()
  })
})

describe('pageCsp', () => {
  it("is the standard's default when nothing is declared, with nothing to send, frame or submit to", () => {
    for (const declared of [undefined, {}, { resourceDomains: 'https://a.com', connectDomains: { 0: 'https://a.com', length: 1 }, frameDomains: null, baseUriDomains: 3 }]) {
      expect(pageCsp(pageSites(declared))).toBe(
        "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self' data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'"
      )
    }
  })

  it('puts each declared site in its own directives', () => {
    const csp = directives(pageCsp(pageSites({ resourceDomains: ['https://cdn.a.com'], connectDomains: ['https://api.a.com', 'wss://live.a.com'], frameDomains: ['https://player.a.com'], baseUriDomains: ['https://base.a.com'] })))
    for (const name of ['script-src', 'style-src', 'img-src', 'font-src', 'media-src']) expect(csp[name], name).toContain('https://cdn.a.com')
    expect(csp['connect-src']).toEqual(['https://api.a.com', 'wss://live.a.com'])
    expect(csp['frame-src']).toEqual(['https://player.a.com'])
    expect(csp['base-uri']).toEqual(['https://base.a.com'])
    expect(csp['script-src']).not.toContain('https://api.a.com')
    expect([csp['object-src'], csp['worker-src'], csp['form-action'], csp['default-src']].flat()).toEqual(Array(4).fill("'none'"))
  })

  it('is the same header whatever hostile thing is declared beside a good one', () => {
    const list = (sites: unknown[]) => pageCsp(pageSites({ resourceDomains: sites, connectDomains: sites, frameDomains: sites, baseUriDomains: sites }))
    expect(list(['https://a.com', ...HOSTILE])).toBe(list(['https://a.com']))
    expect(list(HOSTILE)).toBe(list([]))
    expect(list(['https://a.com', ...HOSTILE])).not.toMatch(/unsafe-eval|[\r\n]/)
  })

  it('keeps each list to a size a header can have', () => {
    expect(pageSites({ resourceDomains: Array.from({ length: 500 }, (_, i) => `https://a${i}.com`) }).resource).toHaveLength(50)
  })
})

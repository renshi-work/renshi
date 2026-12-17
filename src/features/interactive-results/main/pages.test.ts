import { describe, expect, it } from 'vitest'
import { frameRules } from '../../../main/shell/frame-kinds'
import type { ChatId } from '../../../shared/core/ids'
import { LIMITS, type ResultOwner } from '../shared'
import { resultFrameKind, resultHost, ResultPages, type Registered } from './pages'

const owner = (over: Partial<ResultOwner> = {}): ResultOwner => ({ sessionId: 's1', chatId: 'c1' as ChatId, server: 'mobbin', ...over })
const urlOf = (made: Registered) => ('page' in made ? made.page.url : '')
const get = (pages: ResultPages, url: string, method = 'GET') => pages.serve({ url, method })

describe('resultHost', () => {
  it('is one per server and chat, one label with no domain above it, and says neither', () => {
    const hosts = [owner(), owner({ server: 'figma' }), owner({ chatId: 'c2' as ChatId }), owner({ sessionId: 's2' })].map(resultHost)
    expect(new Set(hosts).size).toBe(4)
    for (const host of hosts) expect(host).toMatch(/^r[0-9a-f]{40}$/)
    expect(resultHost(owner())).toBe(resultHost(owner()))
    // No two owners can be written to read as one.
    expect(resultHost(owner({ sessionId: 's1,c1', chatId: 'x' as ChatId }))).not.toBe(resultHost(owner({ chatId: 'c1,x' as ChatId })))
  })
})

describe('ResultPages', () => {
  it('serves a page at its address with its policy as a header', async () => {
    const pages = new ResultPages()
    const made = pages.register({ owner: owner(), html: '<p>é</p>', csp: { resourceDomains: ['https://mobbin.com', 'https://evil.com; script-src *'] } })
    expect(made).toMatchObject({ page: { sites: ['mobbin.com'] } })
    const res = get(pages, urlOf(made))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('<p>é</p>')
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    const csp = res.headers.get('content-security-policy')
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain('https://mobbin.com')
    expect(csp).not.toContain('evil')
  })

  it('answers nothing but an address it gave, exactly', () => {
    const pages = new ResultPages()
    const url = urlOf(pages.register({ owner: owner(), html: 'x' }))
    const [, , host, id] = url.split('/')
    for (const other of [`renshi-result://${host}/`, `renshi-result://${host}/nope`, `${url}/`, `${url}?x`, `${url}/../${id}`, `renshi-result://${resultHost(owner({ server: 'b' }))}/${id}`, `renshi-app://${host}/${id}`, 'renshi-result://', '']) {
      expect(get(pages, other).status, other).toBe(404)
      expect(pages.has(other), other).toBe(false)
    }
    expect(get(pages, url, 'POST').status).toBe(405)
    expect(pages.has(undefined)).toBe(false)
  })

  it('gives each page an address of its own, the origin shared by one server in one chat', () => {
    const pages = new ResultPages()
    const [a, b] = [1, 2].map(() => urlOf(pages.register({ owner: owner(), html: 'x' })))
    expect(a).not.toBe(b)
    expect(new URL(a).host).toBe(new URL(b).host)
  })

  it('stops serving a page, a chat, a session, all', () => {
    const pages = new ResultPages()
    const add = (over?: Partial<ResultOwner>) => urlOf(pages.register({ owner: owner(over), html: 'x' }))
    const [a, b, c, d, e] = [add(), add(), add({ chatId: 'c2' as ChatId }), add({ sessionId: 's2' }), add({ sessionId: 's3' })]
    const served = () => [a, b, c, d, e].map((url) => get(pages, url).status === 200)
    pages.revoke(a)
    expect(served()).toEqual([false, true, true, true, true])
    pages.revokeOwned({ sessionId: 's1', chatId: 'c1' })
    expect(served()).toEqual([false, false, true, true, true])
    pages.revokeOwned({ sessionId: 's1' })
    expect(served()).toEqual([false, false, false, true, true])
    pages.revokeAll()
    expect(served()).toEqual(Array(5).fill(false))
  })

  it('refuses a page over the limit, counted in bytes, and one page too many', () => {
    const pages = new ResultPages()
    expect(pages.register({ owner: owner(), html: 'x'.repeat(LIMITS.pageBytes + 1) })).toEqual({ failed: 'too-large' })
    expect(pages.register({ owner: owner(), html: 'é'.repeat(LIMITS.pageBytes / 2 + 1) })).toEqual({ failed: 'too-large' })
    for (let i = 0; i < LIMITS.pages; i++) expect(pages.register({ owner: owner(), html: 'x' })).toHaveProperty('page')
    expect(pages.register({ owner: owner(), html: 'x' })).toEqual({ failed: 'too-many' })
  })
})

describe("core's rules for these frames", () => {
  const rules = frameRules([resultFrameKind])
  const pages = new ResultPages()
  const [a, b] = ['mobbin', 'figma'].map((server) => urlOf(pages.register({ owner: owner({ server }), html: 'x' })))
  const moves = (url: string, from = a) => rules.navigationAllowed({ url, frameUrl: from, initiatorUrl: from, isMainFrame: false, byMainFrame: false })

  it('let Renshi load a page, and the page go nowhere, not even to itself', () => {
    expect(rules.navigationAllowed({ url: a, frameUrl: 'about:blank', isMainFrame: false, byMainFrame: true })).toBe(true)
    for (const url of [a, b, 'https://example.com/', 'http://localhost/', 'renshi-app://x.apps.renshi/', 'renshi-artifact://file/s/a/x.html', 'file:///etc/passwd', 'about:blank', 'mailto:a@b.c']) {
      expect(moves(url), url).toBe(false)
    }
  })

  it('know no host but these', () => {
    for (const host of ['', 'r', 'kit', `${resultHost(owner())}.x`, `x.${resultHost(owner())}`]) expect(resultFrameKind.isFrameHost(host), host).toBe(false)
    expect(resultFrameKind.isFrameHost(resultHost(owner()))).toBe(true)
  })

  it('grant a page nothing', () => {
    for (const permission of ['clipboard-sanitized-write', 'fullscreen', 'media', 'notifications', 'openExternal']) {
      expect(rules.permissionAllowed({ permission, url: a, isMainFrame: false, frames: () => [] }), permission).toBe(false)
    }
  })
})

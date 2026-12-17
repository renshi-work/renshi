import { createHash, randomUUID } from 'node:crypto'
import { schemeOrigin, type FrameKind } from '../../../main/shell/frame-kinds'
import { LIMITS, type DeclaredSites, type ResultFailure, type ResultOwner, type ResultPage } from '../shared'
import { pageCsp, pageSites } from './page-csp'
import { siteNames } from './sites'

/**
 * `renshi-result://<host>/<page>`, where a page shipped by an MCP server is shown (docs/adr/0011). The page is not
 * trusted: it gets an origin of its server and chat alone, and only addresses handed out by `register` answer.
 *
 * Hosts are one label, with no domain above them: each is a site to Chromium, which so gives each a renderer process of
 * its own (hosts under one parent shared a process, probed on Electron 45). The letter first keeps a hash of digits
 * from reading as an IP address.
 */
export const RESULT_SCHEME = 'renshi-result'

const HOST = /^r[0-9a-f]{40}$/

/** The host of a server's pages in a chat: a hash, so it says neither, and any name makes a valid one. */
export const resultHost = ({ sessionId, chatId, server }: ResultOwner) =>
  `r${createHash('sha256').update(JSON.stringify([sessionId, chatId, server])).digest('hex').slice(0, 40)}`

/** These pages, as core's rules for the window's frames take them (src/main/shell/frame-kinds.ts). */
export const resultFrameKind: FrameKind = {
  scheme: RESULT_SCHEME,
  // No `supportFetchAPI`, `corsEnabled` or `codeCache`: nothing but the page itself is served.
  privileges: { standard: true, secure: true },
  isFrameHost: (host) => HOST.test(host),
  permissions: new Set(),
  movesWithinOrigin: false,
  framesSites: true
}

/** What a page is registered with. */
export interface PageSource {
  owner: ResultOwner
  /** The page as its server sent it, decoded. */
  html: string
  /** `_meta.ui.csp` of the page's resource. */
  csp?: DeclaredSites
  /**
   * Shown again from a saved result (a chat that came back), not at its call's first showing: only then may its pictures'
   * addresses have expired (`main/watch.ts`).
   */
  reopened?: boolean
}

export type Registered = { page: ResultPage } | { failed: ResultFailure }

interface Held {
  owner: ResultOwner
  body: Uint8Array<ArrayBuffer>
  csp: string
  reopened: boolean
}

const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' } })

/** The pages shown now: each `register` gives one an address, which answers until it is revoked. */
export class ResultPages {
  private held = new Map<string, Held>()

  register({ owner, html, csp, reopened = false }: PageSource): Registered {
    if (this.held.size >= LIMITS.pages) return { failed: 'too-many' }
    if (html.length > LIMITS.pageBytes) return { failed: 'too-large' }
    const body = new TextEncoder().encode(html)
    if (body.byteLength > LIMITS.pageBytes) return { failed: 'too-large' }
    const sites = pageSites(csp)
    const url = `${RESULT_SCHEME}://${resultHost(owner)}/${randomUUID()}`
    this.held.set(url, { owner, body, csp: pageCsp(sites), reopened })
    return { page: { url, sites: siteNames(sites) } }
  }

  /** Whether its pictures are judged: a page shown again from a saved result (`PageSource.reopened`). */
  judgesPictures(url: string): boolean {
    return this.held.get(url)?.reopened === true
  }

  /** Whether `url` is one of these pages, exactly as handed out. */
  has(url: string | undefined): url is string {
    return url !== undefined && this.held.has(url)
  }

  /** The page stops being served (one already loaded goes on until its frame goes). */
  revoke(url: string) {
    this.held.delete(url)
  }

  /** A chat's pages, or a session's: closed or deleted. */
  revokeOwned(by: { sessionId: string; chatId?: string }) {
    for (const [url, { owner }] of this.held) {
      if (owner.sessionId === by.sessionId && (by.chatId === undefined || owner.chatId === by.chatId)) this.held.delete(url)
    }
  }

  /** The window's document is gone, every frame with it. */
  revokeAll() {
    this.held.clear()
  }

  /** Answers `renshi-result://`. */
  serve(request: { url: string; method: string }): Response {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
    const origin = schemeOrigin(RESULT_SCHEME, request.url)
    const page = origin && this.held.get(origin + request.url.slice(origin.length))
    if (!page) return NOT_FOUND()
    return new Response(page.body, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': page.csp,
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-dns-prefetch-control': 'off',
        'cache-control': 'no-store'
      }
    })
  }
}

import type { DeclaredSites } from '../shared'
import { isPublicSuffix } from './sites'

/**
 * A page's Content-Security-Policy, from what its server declares (MCP Apps' defaults and mapping, 2026-01-26). Plain
 * functions: what comes in is hostile, and only an address `siteSource` recognises whole ever reaches the header.
 */

/** The sites a page may use, checked: each a CSP source. */
export interface PageSites {
  connect: string[]
  resource: string[]
  frame: string[]
  base: string[]
}

/** Sources kept per list: a header has a size too. */
const MAX_SOURCES = 50

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
/** A scheme, a name of two labels or more ending in a letter one (so no IP address), perhaps a port, perhaps the root path. */
const SOURCE = new RegExp(`^(https|wss)://(\\*\\.)?((?:${LABEL}\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)(?::([0-9]{1,5}))?/?$`)

/** Names that never leave this computer or its network. */
const LOCAL = /(^|\.)(localhost|localdomain|local|internal|intranet|lan|home|corp|private|test|invalid|onion|arpa)$/

/**
 * One declared address as a CSP source, or undefined: `https://mobbin.com`, `https://*.mobbin.com`, with a port if any.
 * Anything else (a path, a user, a quote, a space, a `;`, a bare `*` or scheme, an IP address, a local name, every
 * site of a suffix such as `*.com`) is dropped, never repaired.
 */
export function siteSource(value: unknown, schemes: readonly ('https' | 'wss')[]): string | undefined {
  if (typeof value !== 'string' || value.length > 300) return undefined
  const match = SOURCE.exec(value.toLowerCase())
  if (!match) return undefined
  const [, scheme, wildcard = '', host, port] = match
  if (!(schemes as readonly string[]).includes(scheme) || host.length > 253 || LOCAL.test(host)) return undefined
  if (port !== undefined && !(Number(port) > 0 && Number(port) <= 65535)) return undefined
  if (wildcard && isPublicSuffix(host)) return undefined
  return `${scheme}://${wildcard}${host}${port === undefined ? '' : `:${Number(port)}`}`
}

const sources = (value: unknown, schemes: readonly ('https' | 'wss')[]): string[] =>
  Array.isArray(value) ? [...new Set(value.map((site) => siteSource(site, schemes)).filter((site) => site !== undefined))].slice(0, MAX_SOURCES) : []

/** What a page declared, without what is malformed. */
export function pageSites(declared: DeclaredSites | undefined): PageSites {
  return {
    connect: sources(declared?.connectDomains, ['https', 'wss']),
    resource: sources(declared?.resourceDomains, ['https']),
    frame: sources(declared?.frameDomains, ['https']),
    base: sources(declared?.baseUriDomains, ['https'])
  }
}

const or = (list: string[], none: string) => (list.length ? list.join(' ') : none)

/** The header for a page that may use `sites`. Its inline code runs (the standard's default), `eval` does not. */
export function pageCsp({ connect, resource, frame, base }: PageSites): string {
  const load = (...own: string[]) => [...own, ...resource].join(' ')
  return [
    "default-src 'none'",
    `script-src ${load("'self'", "'unsafe-inline'")}`,
    `style-src ${load("'self'", "'unsafe-inline'")}`,
    `img-src ${load("'self'", 'data:')}`,
    `font-src ${load("'self'")}`,
    `media-src ${load("'self'", 'data:')}`,
    `connect-src ${or(connect, "'none'")}`,
    `frame-src ${or(frame, "'none'")}`,
    "worker-src 'none'",
    "object-src 'none'",
    `base-uri ${or(base, "'self'")}`,
    "form-action 'none'"
  ].join('; ')
}

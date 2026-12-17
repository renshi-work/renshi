import { getDomain, parse } from 'tldts'
import type { PageSites } from './page-csp'

/**
 * How a page's header names the sites it loads from. The public suffix list says where a site's own name starts:
 * `bytescale.mobbin.com` is mobbin.com, `evil.github.io` stays itself (github.io's names belong to anyone).
 */
const OPTIONS = { allowPrivateDomains: true, validateHostname: false } as const

/** Whether anyone can have a name under `host`, as the list knows it (`com`, `co.uk`). Not the hosting companies' own (`github.io`). */
export function isPublicSuffix(host: string): boolean {
  const { publicSuffix, isIcann } = parse(host, { validateHostname: false })
  return !!isIcann && publicSuffix === host
}

/** A host as the user reads it: its site when the list knows its suffix, else whole. `hosts` with `*.` stay a pattern there. */
export function siteName(host: string): string {
  const name = host.replace(/^\*\./, '')
  const { isIcann, isPrivate } = parse(name, OPTIONS)
  return (isIcann || isPrivate ? getDomain(name, OPTIONS) : null) ?? host
}

/** Every site a page may reach, once each, in the order declared. */
export function siteNames({ resource, connect, frame, base }: PageSites): string[] {
  const hosts = [...resource, ...connect, ...frame, ...base].map((source) => source.replace(/^[a-z]+:\/\//, '').replace(/:\d+$/, ''))
  return [...new Set(hosts.map(siteName))]
}

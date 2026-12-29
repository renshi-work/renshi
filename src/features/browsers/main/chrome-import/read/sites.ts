import { isGoogleHost, type ImportSite } from '../../../shared'

/**
 * Which cookies belong to which site. A site is a host as the person knows it, `www.` dropped ("github.com"); its
 * cookies are those the browser would send to it or to its `www.` host: a host-only cookie (`host_key` "github.com")
 * to that host alone, a domain cookie (".github.com") to it and every host under it.
 */

/** The site of a host or a cookie's `host_key`. */
export function siteOf(host: string): string {
  return host.replace(/^\./, '').toLowerCase().replace(/^www\./, '')
}

/** The `host_key`s whose cookies go to `site` or `www.<site>`. */
export function cookieKeysFor(site: string): string[] {
  const keys = new Set<string>()
  for (const host of [site, `www.${site}`]) {
    keys.add(host)
    const labels = host.split('.')
    for (let i = 0; i < labels.length; i++) keys.add(`.${labels.slice(i).join('.')}`)
  }
  return [...keys]
}

/**
 * Whether a cookie the identity holds is the site's own, the ones Bring over again replaces: set for the site or its
 * `www.` host, host-only or domain. A sibling's ("gist.github.com" for "github.com") is another site's and stays; so
 * does a parent domain's (".posthog.com" for "app.posthog.com"), shared with the sites under it (one that comes is set
 * over it). `domain` as Electron gives it: a leading dot for a domain cookie.
 */
export function isSiteCookie(cookie: { domain?: string }, site: string): boolean {
  const host = (cookie.domain ?? '').replace(/^\./, '').toLowerCase()
  const own = siteOf(site)
  return !!host && (host === own || host === `www.${own}`)
}

export interface SiteGroups {
  /** Visited, with cookies; newest visit first; Google's left out. */
  sites: ImportSite[]
  /** With cookies, never visited; most cookies first. */
  more: ImportSite[]
  /** Google's hosts, visited or not, by name. */
  google: string[]
}

/**
 * `visited`: hostnames of the history and their last visit (epoch ms); `cookies`: each `host_key` and its cookies
 * (partitioned ones too). Counts cookies, never reads one.
 */
export function groupSites(visited: Map<string, number>, cookies: Map<string, number>): SiteGroups {
  const lastVisit = new Map<string, number>()
  for (const [host, at] of visited) {
    const site = siteOf(host)
    if (site) lastVisit.set(site, Math.max(lastVisit.get(site) ?? 0, at))
  }
  const count = (site: string) => cookieKeysFor(site).reduce((sum, key) => sum + (cookies.get(key) ?? 0), 0)
  const google = new Set<string>()
  const used = new Set<string>()
  const sites: ImportSite[] = []
  for (const [site, at] of lastVisit) {
    const n = count(site)
    if (!n) continue
    for (const key of cookieKeysFor(site)) if (cookies.has(key)) used.add(key)
    if (isGoogleHost(site)) google.add(site)
    else sites.push({ host: site, lastVisit: at, cookies: n })
  }
  const unvisited = new Set<string>()
  for (const key of cookies.keys()) {
    if (used.has(key)) continue
    const site = siteOf(key)
    if (site && !lastVisit.has(site)) unvisited.add(site)
  }
  const more: ImportSite[] = []
  for (const site of unvisited) {
    if (isGoogleHost(site)) google.add(site)
    else more.push({ host: site, cookies: count(site) })
  }
  return {
    sites: sites.sort((a, b) => (b.lastVisit ?? 0) - (a.lastVisit ?? 0) || a.host.localeCompare(b.host)),
    more: more.sort((a, b) => b.cookies - a.cookies || a.host.localeCompare(b.host)),
    google: [...google].sort()
  }
}

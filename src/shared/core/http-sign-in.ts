import type { HttpSignIn } from './projects'

/**
 * HTTP sign-in rules, pure so main (the browser's `login` handler, the briefing) and the settings
 * form agree. A sign-in is used for a URL only when the URL's
 * origin is exactly the sign-in's origin and its path is the sign-in's path or a page under it.
 * The origin is the boundary the password never leaves; the path narrows it on one server, as a
 * browser scopes Basic Auth (RFC 7617 §2.2).
 */

/** One site, or one page of it and the pages under it. */
export interface SignInSite {
  /** `scheme://host[:port]`, as `new URL(x).origin` prints it. */
  origin: string
  /** `/` for the whole site, else the page path without a trailing slash. */
  path: string
}

export type SiteCheck = ({ ok: true } & SignInSite) | { ok: false; message: string }

/**
 * The site a typed address names. A bare host is read as https (localhost as http, like the
 * address bar); query and fragment are dropped, credentials in the address refused.
 */
export function checkSignInAddress(raw: string): SiteCheck {
  const input = raw.trim()
  if (!input) return { ok: false, message: 'Enter the site’s address' }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input)
    ? input
    : /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(input)
      ? `http://${input}`
      : `https://${input}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return { ok: false, message: 'Enter a web address, for example https://staging.example.com' }
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname) {
    return { ok: false, message: 'Enter a web address, for example https://staging.example.com' }
  }
  if (url.username || url.password) return { ok: false, message: 'Remove the username and password from the address' }
  if (url.hostname.includes('*')) return { ok: false, message: 'Wildcards are not supported: add each site on its own' }
  return { ok: true, origin: url.origin, path: url.pathname.replace(/\/+$/, '') || '/' }
}

/** How a site is written: its origin, plus its path when it has one. */
export const siteAddress = (site: SignInSite) => (site.path === '/' ? site.origin : `${site.origin}${site.path}`)

/** `/a/b` covers `/a/b` and `/a/b/…`, never `/a/bc`. `/` covers everything. */
const pathCovers = (scope: string, pathname: string) => scope === '/' || pathname === scope || pathname.startsWith(`${scope}/`)

/**
 * The sign-in for a URL, or undefined. When several cover it (the whole site and one section),
 * the longer path wins.
 */
export function signInFor<T extends Pick<HttpSignIn, 'address'>>(signIns: readonly T[], url: string): T | undefined {
  let request: URL
  try {
    request = new URL(url)
  } catch {
    return undefined
  }
  let best: { signIn: T; path: string } | undefined
  for (const signIn of signIns) {
    const site = checkSignInAddress(signIn.address)
    if (!site.ok || site.origin !== request.origin || !pathCovers(site.path, request.pathname)) continue
    if (!best || site.path.length > best.path.length) best = { signIn, path: site.path }
  }
  return best?.signIn
}

/** A free variable name: `base`, else `base_2`, `base_3`… */
export function freeVariableName(base: string, taken: Iterable<string>): string {
  const names = new Set(taken)
  if (!names.has(base)) return base
  let n = 2
  while (names.has(`${base}_${n}`)) n++
  return `${base}_${n}`
}

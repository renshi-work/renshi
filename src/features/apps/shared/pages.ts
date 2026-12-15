import type { AppKeyDef, AppManifest } from './apps'

/**
 * The pages of an app that show one item (an issue, a work item), as its manifest declares them (`renshi.pages`):
 * where the item is in the app and what its address on the web looks like. One declaration feeds the links Renshi
 * opens in the app, the agent's `open_app_page` and its briefing.
 *
 * `{ "name": "Issue", "path": "/issues/:key", "url": "https://linear.app/*\/issue/:key/*" }`
 */
export interface AppPageDef {
  /** What the page shows, in the singular: "Issue", "Work item". */
  name: string
  /** The app's route with its parameters: `/issues/:key`, `/items?open=:id`. */
  path: string
  /**
   * The item's address on the web, or several. After the origin (`https://linear.app`, `https://*.visualstudio.com`, or
   * `{{SITE}}`, a site key's value): `:name` takes one segment or one query value, `*` any one segment, a last `/*`
   * whatever follows, if anything, and `{{NAME}}` the value of a plain key of the app. Query values named must be
   * there; others are ignored, like the hash. Absent: only the agent opens it, by its path.
   */
  url?: string | string[]
}

export type PageParams = Record<string, string>
/** A plain key's value (`AppInstallation.keyValues`). */
export type PlainValues = Record<string, string> | undefined

/** An app's page an item is at. */
export interface AppPageMatch {
  page: AppPageDef
  params: PageParams
  /** The app's path, the parameters filled in. */
  path: string
}

const ORIGIN = /^(https?:\/\/[^/?#]+|\{\{[A-Za-z_]\w*\}\})(\/[^?#]*)?(?:\?([^#]*))?$/
const PLACEHOLDER = /^\{\{([A-Za-z_]\w*)\}\}$/
const PARAM = /^:([A-Za-z_]\w*)$/

const segmentsOf = (path: string) => path.split('/').filter(Boolean)
const queryOf = (query: string | undefined): [string, string][] =>
  (query ?? '')
    .split('&')
    .filter(Boolean)
    .map((pair) => {
      const at = pair.indexOf('=')
      return at < 0 ? [pair, ''] : [pair.slice(0, at), pair.slice(at + 1)]
    })

const decoded = (text: string): string | undefined => {
  try {
    return decodeURIComponent(text)
  } catch {
    return undefined
  }
}

/** Whether one of a path's steps, or of a value's in it, is `.` or `..`, however encoded: in an address the app makes, a step up. */
export const hasDotStep = (text: string): boolean =>
  text
    .replace(/%(?:25)*2e/gi, '.')
    .split(/[/\\?#&=]|%(?:25)*(?:2f|5c)/i)
    .some((step) => step === '.' || step === '..')

/**
 * Whether a link may put this value in an app's path: never a `{{KEY}}` (main would fill the key in a request the app
 * makes with it), nor a step up.
 */
const safeParam = (value: string) => value !== '' && !hasDotStep(value) && !value.includes('{{')

/** Takes `value` (already decoded) for a pattern's part; false when it does not fit. */
function take(part: string, value: string | undefined, params: PageParams, values: PlainValues, caseless: boolean): boolean {
  if (value === undefined) return false
  if (part === '*') return true
  const param = PARAM.exec(part)?.[1]
  if (param) {
    if (!safeParam(value) || (params[param] !== undefined && params[param] !== value)) return false
    params[param] = value
    return true
  }
  const key = PLACEHOLDER.exec(part)?.[1]
  const wanted = key ? values?.[key] : decoded(part)
  if (!wanted) return false
  return caseless ? wanted.toLowerCase() === value.toLowerCase() : wanted === value
}

function takePath(pattern: string[], segments: string[], params: PageParams, values: PlainValues, caseless: boolean): boolean {
  const open = pattern.at(-1) === '*' && caseless
  const fixed = open ? pattern.slice(0, -1) : pattern
  if (open ? segments.length < fixed.length : segments.length !== fixed.length) return false
  return fixed.every((part, i) => take(part, decoded(segments[i]), params, values, caseless))
}

function hostFits(pattern: string, host: string): boolean {
  const wanted = pattern.toLowerCase()
  return wanted.startsWith('*.') ? host.endsWith(wanted.slice(1)) && host.length > wanted.length - 1 : wanted === host
}

/** The parameters `href` gives a web address pattern, or undefined when it is another address. */
function matchUrl(pattern: string, href: string, values: PlainValues): PageParams | undefined {
  const parts = ORIGIN.exec(pattern)
  if (!parts || !URL.canParse(href)) return undefined
  const url = new URL(href)
  const site = PLACEHOLDER.exec(parts[1])?.[1]
  if (site) {
    const value = values?.[site]
    if (!value || !URL.canParse(value) || new URL(value).host !== url.host) return undefined
  } else {
    const [protocol, host] = parts[1].split('://')
    if (url.protocol !== `${protocol}:` || !hostFits(host, url.host)) return undefined
  }
  const params: PageParams = {}
  if (!takePath(segmentsOf(parts[2] ?? ''), segmentsOf(url.pathname), params, values, true)) return undefined
  for (const [name, part] of queryOf(parts[3])) if (!take(part, url.searchParams.get(name) ?? undefined, params, values, false)) return undefined
  return params
}

/** A page's path with its parameters: `/issues/:key` and `{ key: 'ENG-12' }` give `/issues/ENG-12`. */
export function appPagePath(page: Pick<AppPageDef, 'path'>, params: PageParams): string {
  const [path, query] = page.path.split('?')
  const filled = (part: string) => {
    const param = PARAM.exec(part)?.[1]
    return param ? encodeURIComponent(params[param] ?? '') : part
  }
  const search = queryOf(query).map(([name, part]) => `${name}=${filled(part)}`)
  return `/${segmentsOf(path).map(filled).join('/')}${search.length ? `?${search.join('&')}` : ''}`
}

const urlsOf = (page: AppPageDef): string[] => (page.url === undefined ? [] : [page.url].flat())

/** The page of an app a web link's item is at; undefined when the app does not know the link. */
export function matchAppLink(pages: AppManifest['pages'], href: string, values: PlainValues): AppPageMatch | undefined {
  for (const page of pages ?? []) {
    for (const pattern of urlsOf(page)) {
      const params = matchUrl(pattern, href, values)
      if (params) return { page, params, path: appPagePath(page, params) }
    }
  }
  return undefined
}

/** The declared page an app's path is on (its other query values ignored); undefined for a list, a settings page… */
export function matchAppPath(pages: AppManifest['pages'], path: string): AppPageMatch | undefined {
  if (!path.startsWith('/') || path.startsWith('//')) return undefined
  const url = new URL(path, 'renshi://app')
  for (const page of pages ?? []) {
    const [pattern, query] = page.path.split('?')
    const params: PageParams = {}
    if (!takePath(segmentsOf(pattern), segmentsOf(url.pathname), params, undefined, false)) continue
    if (!queryOf(query).every(([name, part]) => take(part, url.searchParams.get(name) ?? undefined, params, undefined, false))) continue
    return { page, params, path: appPagePath(page, params) }
  }
  return undefined
}

/**
 * What tells two pages of an app apart: the item, for a declared page (`/issues/ENG-12?comment=3` is ENG-12's), else the
 * whole path. Two tabs never hold the same one.
 */
export const appPageIdentity = (pages: AppManifest['pages'], path: string): string => matchAppPath(pages, path)?.path ?? path

/** A path's address on the web, when its page's pattern says all of it (no `*` but a last one); undefined otherwise. */
export function appPageUrl(pages: AppManifest['pages'], path: string, values: PlainValues): string | undefined {
  const match = matchAppPath(pages, path)
  for (const pattern of match ? urlsOf(match.page) : []) {
    const parts = ORIGIN.exec(pattern)
    if (!parts || parts[1].includes('*')) continue
    const site = PLACEHOLDER.exec(parts[1])?.[1]
    const origin = site ? values?.[site]?.replace(/\/+$/, '') : parts[1]
    const fill = (part: string): string | undefined => {
      if (part === '*') return undefined
      const param = PARAM.exec(part)?.[1]
      const key = PLACEHOLDER.exec(part)?.[1]
      const value = param ? match!.params[param] : key ? values?.[key] : undefined
      return param || key ? value && encodeURIComponent(value) : part
    }
    const segments = segmentsOf(parts[2] ?? '')
    if (segments.at(-1) === '*') segments.pop()
    const path = segments.map(fill)
    const query = queryOf(parts[3]).map(([name, part]) => [name, fill(part)] as const)
    if (!origin || path.includes(undefined) || query.some(([, value]) => value === undefined)) continue
    return `${origin}/${path.join('/')}${query.length ? `?${query.map(([name, value]) => `${name}=${value}`).join('&')}` : ''}`
  }
  return undefined
}

const paramsIn = (parts: string[]) => parts.flatMap((part) => PARAM.exec(part)?.[1] ?? [])

/** What is wrong with a page's path, or undefined. */
export function pagePathProblem(path: string): string | undefined {
  if (!/^\/(?!\/)[^#{}]*$/.test(path)) return 'a route of the app, such as /issues/:key'
  const [pathname, query] = path.split('?')
  const parts = [...segmentsOf(pathname), ...queryOf(query).map(([, part]) => part)]
  if (parts.includes('*')) return 'no * in a path'
  return paramsIn(parts).length ? undefined : 'a parameter for the item, such as /issues/:key'
}

/** What is wrong with a page's web address, or undefined: `keys` are the app's. */
export function pageUrlProblem(url: string, path: string, keys: AppKeyDef[]): string | undefined {
  const parts = ORIGIN.exec(url)
  if (!parts) return 'an address such as https://linear.app/*/issue/:key, or {{SITE_KEY}}/… for a site key of this app'
  const site = PLACEHOLDER.exec(parts[1])?.[1]
  if (site && !keys.some((key) => key.name === site && key.format === 'site')) return `{{${site}}} is not a site key of this app`
  const host = site ? '' : parts[1].split('://')[1]
  if (host.replace(/^\*\.(?=[^.]+\.)/, '').includes('*') || /[{}@]/.test(host)) return 'a host, or *.host.com for its subdomains'
  const inside = [...segmentsOf(parts[2] ?? ''), ...queryOf(parts[3]).map(([, part]) => part)]
  for (const part of inside) {
    if (!/[{}]/.test(part)) continue
    const name = PLACEHOLDER.exec(part)?.[1]
    const key = keys.find((k) => k.name === name)
    if (!key || (key.secret !== false && key.format !== 'site')) return `${part}: only a plain key of this app (secret: false), as a whole segment`
  }
  const [pathname, query] = path.split('?')
  const wanted = paramsIn([...segmentsOf(pathname), ...queryOf(query).map(([, part]) => part)])
  const given = paramsIn(inside)
  const lacking = wanted.find((name) => !given.includes(name))
  return lacking ? `it lacks :${lacking}, which the path needs` : undefined
}

import { isWebUrl } from '../../../shared/core/links'

/** How a request goes out: Electron's `net.fetch` in the app (./electron.ts), a fake in the tests. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>

const TIMEOUT_MS = 5000
/** Enough of a home page to reach its `<head>`. */
const HTML_MAX_BYTES = 256 * 1024
const ICON_MAX_BYTES = 200 * 1024
const MISS_TTL_MS = 5 * 60 * 1000
const MAX_HOPS = 5
/** Sites kept, the one asked least recently dropped first. */
const MAX_SITES = 500

/**
 * The icon of a site, for a link written in the message box (`links.favicon`): the site's own `<link rel="icon">`
 * from its home page, else `/favicon.ico`, as a data URL, so the window never loads a site's icon itself.
 * Asked of the site itself, no third-party service, without cookies. Kept per origin for the launch (the 500 asked
 * last); a miss for 5 minutes.
 *
 * The site asked may be any (the user's dev server on localhost gets its icon), but none of its answers may send Renshi on
 * to a loopback, private or link-local address (`isPrivateHost`) unless it is one itself: redirects (5 at most) are
 * followed by hand and each hop is checked, as is each icon the page declares. Only the address as written is checked:
 * a public name that resolves to a private address (DNS rebinding) is not caught.
 */
export function faviconFinder(fetcher: Fetcher): (url: string) => Promise<string | null> {
  const cache = new Map<string, Promise<string | null>>()

  /** A response and the address it came from, after the redirects a site may make; null when one goes where it may not. */
  async function get(url: string): Promise<{ response: Response; url: string } | null> {
    let current = url
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const response = await fetcher(current, { credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
      const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      if (!location) return { response, url: current }
      void response.body?.cancel().catch(() => undefined)
      const next = new URL(location, current).href
      if (!mayHop(current, next)) return null
      current = next
    }
    return null
  }

  async function findIcon(origin: string): Promise<string | null> {
    const home = `${origin}/`
    const candidates = [...(await declaredIcons(home)), new URL('/favicon.ico', origin).href]
    for (const href of candidates) {
      const icon = await fetchIcon(href)
      if (icon) return icon
    }
    return null
  }

  /** The icons the home page declares, those it may send Renshi to. */
  async function declaredIcons(home: string): Promise<string[]> {
    const found = await get(home).catch(() => null)
    if (!found?.response.ok || !/text\/html/i.test(found.response.headers.get('content-type') ?? '')) return []
    const html = new TextDecoder().decode(await readAtMost(found.response, HTML_MAX_BYTES))
    return iconLinks(html, found.url).filter((href) => mayHop(found.url, href))
  }

  async function fetchIcon(href: string): Promise<string | null> {
    const response = (await get(href).catch(() => null))?.response
    if (!response?.ok) return null
    const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const bytes = await readAtMost(response, ICON_MAX_BYTES + 1)
    if (!bytes.length || bytes.length > ICON_MAX_BYTES) return null
    const mime = type.startsWith('image/') ? type : sniffImage(bytes)
    if (!mime) return null
    return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
  }

  return (url) => {
    if (!isWebUrl(url)) return Promise.resolve(null)
    let origin: string
    try {
      origin = new URL(url).origin
    } catch {
      return Promise.resolve(null)
    }
    let icon = cache.get(origin)
    cache.delete(origin)
    if (!icon) {
      const job = findIcon(origin).catch(() => null)
      icon = job
      // A miss may be the network (offline, VPN off): asked again after a while.
      void job.then((found) => found || setTimeout(() => cache.get(origin) === job && cache.delete(origin), MISS_TTL_MS))
    }
    cache.set(origin, icon)
    for (const old of cache.keys()) {
      if (cache.size <= MAX_SITES) break
      cache.delete(old)
    }
    return icon
  }
}

/** Whether a page at `from` may send Renshi on to `to`: a web address, and not a private one unless `from` is private too. */
function mayHop(from: string, to: string): boolean {
  try {
    const next = new URL(to)
    return /^https?:$/.test(next.protocol) && (!isPrivateHost(next.hostname) || isPrivateHost(new URL(from).hostname))
  } catch {
    return false
  }
}

/**
 * A loopback, private, link-local or unspecified address, or a name only this network knows (`localhost`, `*.localhost`,
 * `*.local`), as a URL's `hostname` writes it (IPv6 in brackets; the URL parser already turned other IPv4 forms into
 * dotted ones). The name is not resolved.
 */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  const v4 = ipv4(host)
  if (v4) return privateV4(v4)
  if (!host.startsWith('[')) return false
  const v6 = host.slice(1, -1)
  if (v6 === '::1' || v6 === '::') return true
  if (/^f[cd][0-9a-f]{0,2}:/.test(v6) || /^fe[89ab][0-9a-f]?:/.test(v6)) return true
  // An IPv4 address mapped into IPv6: `::ffff:192.168.0.1`, which the URL parser writes `::ffff:c0a8:1`.
  const mapped = /^::ffff:(?:([\d.]+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(v6)
  if (!mapped) return false
  if (mapped[1]) return !!ipv4(mapped[1]) && privateV4(ipv4(mapped[1])!)
  const [hi, lo] = [parseInt(mapped[2], 16), parseInt(mapped[3], 16)]
  return privateV4([hi >> 8, hi & 255, lo >> 8, lo & 255])
}

function ipv4(host: string): number[] | undefined {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return undefined
  const parts = host.split('.').map(Number)
  return parts.every((n) => n <= 255) ? parts : undefined
}

const privateV4 = ([a, b]: number[]) => a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)

/** The icons a page's HTML declares (`<link rel="icon">`), absolute against `base`, the ones a tab would show first. */
export function iconLinks(html: string, base: string): string[] {
  const icons: { href: string; rank: number }[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attribute(tag, 'rel')?.toLowerCase().split(/\s+/) ?? []
    const href = attribute(tag, 'href')
    if (!href || !rel.includes('icon')) continue
    try {
      const sizes = attribute(tag, 'sizes') ?? ''
      // A small icon first (what a tab shows), then the rest in page order.
      const rank = /\b(16|32|48)x\1\b/.test(sizes) ? 0 : /\.svg(\?|$)/i.test(href) ? 1 : 2
      icons.push({ href: new URL(href, base).href, rank })
    } catch {
      // An href that is not a URL.
    }
  }
  return icons.sort((a, b) => a.rank - b.rank).map((i) => i.href).filter((href) => /^https?:/i.test(href))
}

/** The body up to `max` bytes, then the rest is dropped. */
async function readAtMost(response: Response, max: number): Promise<Uint8Array> {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < max) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  void reader.cancel().catch(() => undefined)
  return Buffer.concat(chunks).subarray(0, max)
}

/** Servers often send icons as octet-stream or text/plain: their first bytes tell. */
export function sniffImage(bytes: Uint8Array): string | null {
  const head = Buffer.from(bytes.subarray(0, 16))
  if (head.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0]))) return 'image/x-icon'
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (head.subarray(0, 3).equals(Buffer.from([0x47, 0x49, 0x46]))) return 'image/gif'
  if (head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (head.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  if (/^\s*(<\?xml|<svg)/i.test(Buffer.from(bytes.subarray(0, 256)).toString('utf8'))) return 'image/svg+xml'
  return null
}

function attribute(tag: string, name: string): string | undefined {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return match ? (match[1] ?? match[2] ?? match[3]).replace(/&amp;/g, '&') : undefined
}

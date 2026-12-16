import { isWebUrl } from '../../../shared/core/links'
import { checkedGet, mayHop, type Fetcher } from './web-get'

const TIMEOUT_MS = 5000
/** Enough of a home page to reach its `<head>`. */
const HTML_MAX_BYTES = 256 * 1024
const ICON_MAX_BYTES = 200 * 1024
const MISS_TTL_MS = 5 * 60 * 1000
/** Sites kept, the one asked least recently dropped first. */
const MAX_SITES = 500

/**
 * The icon of a site, for a link written in the message box (`links.favicon`): the site's own `<link rel="icon">`
 * from its home page, else `/favicon.ico`, as a data URL, so the window never loads a site's icon itself.
 * Asked of the site itself, no third-party service, without cookies. Kept per origin for the launch (the 500 asked
 * last); a miss for 5 minutes.
 *
 * The site asked may be any (the user's dev server on localhost gets its icon), but none of its answers may send Renshi on
 * to a loopback, private or link-local address unless it is one itself: each redirect is checked (`checkedGet`), as is
 * each icon the page declares.
 */
export function faviconFinder(fetcher: Fetcher): (url: string) => Promise<string | null> {
  const cache = new Map<string, Promise<string | null>>()

  const get = (url: string) => checkedGet(fetcher, url, () => ({ signal: AbortSignal.timeout(TIMEOUT_MS) }))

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

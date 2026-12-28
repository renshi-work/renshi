import { isPrivateHost } from '../../../shared/core/private-host'

export { isPrivateHost }

/** How one request goes out, a redirect handed back as it is: Electron's `net.request` in the app (./electron.ts), a fake in the tests. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>

const MAX_HOPS = 5

/**
 * A GET without cookies, its redirects (5 at most) followed by hand: the response and the address it came from, or null
 * when the site sends Renshi where it may not (`mayHop`) or round in circles. Only the address as written is checked: a
 * public name that resolves to a private address (DNS rebinding) is not caught. `init` is asked at each hop, so a time
 * limit it makes is each hop's own.
 */
export async function checkedGet(fetcher: Fetcher, url: string, init: () => Pick<RequestInit, 'headers' | 'signal'>): Promise<{ response: Response; url: string } | null> {
  let current = url
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const response = await fetcher(current, { ...init(), credentials: 'omit', redirect: 'manual' })
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
    if (!location) return { response, url: current }
    void response.body?.cancel().catch(() => undefined)
    const next = new URL(location, current).href
    if (!mayHop(current, next)) return null
    current = next
  }
  return null
}

/** Whether a page at `from` may send Renshi on to `to`: a web address, and not a private one unless `from` is private too. */
export function mayHop(from: string, to: string): boolean {
  try {
    const next = new URL(to)
    return /^https?:$/.test(next.protocol) && (!isPrivateHost(next.hostname) || isPrivateHost(new URL(from).hostname))
  } catch {
    return false
  }
}

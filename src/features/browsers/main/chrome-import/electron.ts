import { session } from 'electron'
import { identityPartition } from '../../shared'
import type { ImportCookies } from './index'
import { isSiteCookie } from './read/sites'
import type { ImportCookie } from './types'

/**
 * The one place an import touches Electron: an identity's cookies, on its partition (`persist:renshi-identity-<id>`),
 * so the rest of the folder is tested in Node on fakes.
 */
export const identityCookies: ImportCookies = {
  async set(identity: string, cookie: ImportCookie) {
    await session.fromPartition(identityPartition(identity)).cookies.set(cookie)
  },
  /** Bring over again: the site's own cookies go before the browser's come (`isSiteCookie`: not its subdomains'). */
  async remove(identity: string, host: string) {
    const { cookies } = session.fromPartition(identityPartition(identity))
    // Every cookie under the host comes back (subdomains too): only the site's own are removed.
    for (const cookie of await cookies.get({ domain: host })) {
      if (!isSiteCookie(cookie, host)) continue
      const domain = (cookie.domain ?? host).replace(/^\./, '')
      const url = `${cookie.secure ? 'https' : 'http'}://${domain}${cookie.path ?? '/'}`
      await cookies.remove(url, cookie.name).catch(() => {})
    }
  }
}

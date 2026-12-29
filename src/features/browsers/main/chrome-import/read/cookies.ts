import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { isGoogleHost } from '../../../shared'
import type { ImportCookie, ReadCookies } from '../types'
import { decryptCookie, type CookieKeys } from './crypto'
import { hasColumn } from './files'
import { cookieKeysFor, siteOf } from './sites'

/**
 * A profile's `Cookies` database (`Network/Cookies` in newer Chromium on Windows). `cookieCounts` reads only hosts;
 * `readCookies` reads the values of the sites asked, never Google's.
 */

export function cookiesFile(profile: string): string {
  const network = join(profile, 'Network', 'Cookies')
  return existsSync(network) ? network : join(profile, 'Cookies')
}

/** Each `host_key` and how many cookies it has (partitioned ones too): no value read. */
export function cookieCounts(db: DatabaseSync): Map<string, number> {
  const rows = db.prepare('select host_key as host, count(*) as n from cookies group by host_key').all() as { host: string; n: number }[]
  return new Map(rows.map((r) => [r.host, r.n]))
}

export function metaVersion(db: DatabaseSync): number {
  try {
    const row = db.prepare("select value from meta where key = 'version'").get() as { value?: unknown } | undefined
    return Number(row?.value) || 0
  } catch {
    return 0
  }
}

interface CookieRow {
  host_key: string
  name: string
  value: string
  encrypted_value: Uint8Array
  path: string
  /** Seconds since 1970 (converted in the query: Chromium's µs since 1601 pass 2^53); 0: none. */
  expires: number
  is_secure: number
  is_httponly: number
  has_expires: number
  samesite: number
  partition: string
}

const SAME_SITE: Record<number, ImportCookie['sameSite']> = { 0: 'no_restriction', 1: 'lax', 2: 'strict' }

/**
 * Chromium refuses to set SameSite=None without Secure, yet an old profile still holds such cookies (set before the
 * rule): they come as unspecified (Lax by default, as Chromium treats a cookie that says nothing) rather than not at all.
 */
function sameSiteOf(samesite: number, secure: boolean): ImportCookie['sameSite'] {
  const value = SAME_SITE[samesite] ?? 'unspecified'
  return value === 'no_restriction' && !secure ? 'unspecified' : value
}

/** The cookies of `sites` (`ImportSite.host`), decrypted with `keys`. `now`: epoch ms, to leave out the expired. */
export function readCookies(db: DatabaseSync, sites: string[], keys: CookieKeys, now: number): ReadCookies {
  const present = new Set(cookieCounts(db).keys())
  const owner = new Map<string, string>()
  for (const site of new Set(sites.map(siteOf))) {
    if (!site || isGoogleHost(site)) continue
    for (const key of cookieKeysFor(site)) if (present.has(key) && !isGoogleHost(key) && !owner.has(key)) owner.set(key, site)
  }
  const out: ReadCookies = { cookies: [], partitioned: [], undecryptable: {} }
  if (!owner.size) return out
  const version = metaVersion(db)
  const partition = hasColumn(db, 'cookies', 'top_frame_site_key') ? 'top_frame_site_key' : "''"
  const hostKeys = [...owner.keys()]
  const rows = db
    .prepare(
      `select host_key, name, value, encrypted_value, path, is_secure, is_httponly, has_expires, samesite, ${partition} as partition,
        case when expires_utc > 0 then expires_utc / 1000000 - 11644473600 else 0 end as expires
       from cookies where host_key in (${hostKeys.map(() => '?').join(',')})`
    )
    .all(...hostKeys) as unknown as CookieRow[]
  const partitioned = new Set<string>()
  for (const row of rows) {
    if (row.partition) {
      partitioned.add(owner.get(row.host_key)!)
      continue
    }
    const session = !row.has_expires || !row.expires
    if (!session && row.expires * 1000 <= now) continue
    const value = row.value || (row.encrypted_value?.length ? decryptCookie(row.encrypted_value, row.host_key, version, keys) : '')
    if (value === null) {
      out.undecryptable[row.host_key] = (out.undecryptable[row.host_key] ?? 0) + 1
      continue
    }
    const domainCookie = row.host_key.startsWith('.')
    const secure = !!row.is_secure
    out.cookies.push({
      url: `${secure ? 'https' : 'http'}://${row.host_key.replace(/^\./, '')}${row.path || '/'}`,
      name: row.name,
      value,
      ...(domainCookie ? { domain: row.host_key } : {}),
      path: row.path || '/',
      secure,
      httpOnly: !!row.is_httponly,
      ...(session ? {} : { expirationDate: row.expires }),
      sameSite: sameSiteOf(row.samesite, secure)
    })
  }
  out.partitioned = [...partitioned].sort()
  return out
}

import type { DatabaseSync } from 'node:sqlite'
import type { ImportVisitRow } from '../types'
import { CHROME_EPOCH_MS, toChromeTime } from './crypto'

/**
 * A profile's `History` database: `urls` (one row per address, its last visit) and `visits` (one per visit, its
 * `transition`). A visit counts as a page as Chromium's own history shows it: the end of its redirect chain, not a
 * frame, an http(s) address.
 */

/** `transition`'s bits: the chain's end, and the core types of frames. */
const VISIBLE = `(v.transition & 0x20000000) != 0 and (v.transition & 0xff) not in (3, 4)`
const HTTP = `(u.url like 'http://%' or u.url like 'https://%')`
/** Core types the person chose: typed (1), a bookmark (2), a suggestion (5), a keyword search (9). */
const TYPED = new Set([1, 2, 5, 9])

/** Each hostname of the history (lowercase) and its last visit, epoch ms. */
export function visitedHosts(db: DatabaseSync): Map<string, number> {
  const rows = db
    .prepare(`select u.url as url, u.last_visit_time / 1000 - ${CHROME_EPOCH_MS} as at from urls u where u.hidden = 0 and u.last_visit_time > 0 and ${HTTP}`)
    .all() as { url: string; at: number }[]
  const hosts = new Map<string, number>()
  for (const { url, at } of rows) {
    const host = hostnameOf(url)
    if (host) hosts.set(host, Math.max(hosts.get(host) ?? 0, at))
  }
  return hosts
}

/** Pages visited since `since` (epoch ms). */
export function countPages(db: DatabaseSync, since: number): number {
  const row = db
    .prepare(`select count(*) as n from visits v join urls u on u.id = v.url where v.visit_time >= ? and ${VISIBLE} and ${HTTP}`)
    .get(toChromeTime(since)) as { n: number }
  return row.n
}

/** Pages visited since `since` (epoch ms), oldest first. */
export function readVisits(db: DatabaseSync, since: number): ImportVisitRow[] {
  const rows = db
    .prepare(
      `select u.url as url, u.title as title, v.visit_time / 1000 - ${CHROME_EPOCH_MS} as at, v.transition & 0xff as core
       from visits v join urls u on u.id = v.url where v.visit_time >= ? and ${VISIBLE} and ${HTTP} order by v.visit_time, v.id`
    )
    .all(toChromeTime(since)) as { url: string; title: string | null; at: number; core: number }[]
  return rows.filter((r) => hostnameOf(r.url)).map((r) => ({ url: r.url, title: r.title ?? '', at: r.at, typed: TYPED.has(r.core) }))
}

function hostnameOf(url: string): string | undefined {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.hostname.toLowerCase() || undefined : undefined
  } catch {
    return undefined
  }
}

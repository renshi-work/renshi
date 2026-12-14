import type { Client } from './client'
import { details } from './detail'
import { directory } from './directory'
import { lists } from './lists'
import { metadata } from './metadata'
import { writes } from './writes'

/**
 * Reading and writing work items: the pages (data.ts) and the background check (news.ts) share it. Each part has its
 * file: what projects and teams are made of (metadata.ts), the lists (lists.ts), one work item's page (detail.ts), people
 * (directory.ts) and the changes (writes.ts). They share one memory of answers kept a while.
 */

export { FIRST, MOST } from './lists'
export { pathOf, toPerson } from './metadata'

export type WorkItems = ReturnType<typeof workItems>

export function workItems(client: Client) {
  const meta = metadata(client)
  const rows = lists(client, meta)
  return { ...meta, ...rows, ...details(client, meta, rows), ...directory(client, meta), ...writes(client, rows) }
}

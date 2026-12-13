import { eq } from 'drizzle-orm'
import type { drizzle } from 'drizzle-orm/node-sqlite'
import type { Client } from './client'
import { memory } from './schema'

/**
 * People's own names, by identity id. Azure DevOps keeps two names for each person: the one its pages show
 * (`customDisplayName`, which work items, comments and team members carry: "ADAM Mélanie (ENGIE Belgium)" in many
 * organizations) and their own (`providerDisplayName`, "Mélanie Adam"), which only the identities API gives.
 */

/** Asked again after this: a name changes now and then. */
const STALE = 30 * 24 * 60 * 60_000
/** Identities per request: their ids go in the address. */
const BATCH = 50
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** The id of someone listed by Graph (work-items.ts): `graph:` and their descriptor, which the identities API takes too. */
const GRAPH = 'graph:'
/** Ids by any case; a descriptor's case matters. */
const keyOf = (id: string) => (id.startsWith(GRAPH) ? id : id.toLowerCase())

/** By id: the name, '' when the identity has none, and when it was asked. */
type Kept = Record<string, { name: string; at: number }>

export function ownNames(db: ReturnType<typeof drizzle>, client: Client) {
  let kept: Kept | undefined
  const load = async () => (kept ??= ((await db.select().from(memory).where(eq(memory.name, 'people')))[0]?.value as Kept | undefined) ?? {})

  /** Their names, kept between launches, those not kept asked of Azure DevOps. No ids: every name kept. */
  return async function names(ids: string[]): Promise<Record<string, string>> {
    const all = await load()
    const now = Date.now()
    const missing = [...new Set(ids.map(keyOf))].filter((id) => (ID.test(id) || id.startsWith(GRAPH)) && !(all[id] && now - all[id].at < STALE))
    const batches = [missing.filter((id) => !id.startsWith(GRAPH)), missing.filter((id) => id.startsWith(GRAPH))].flatMap((some) =>
      Array.from({ length: Math.ceil(some.length / BATCH) }, (_, i) => some.slice(i * BATCH, (i + 1) * BATCH))
    )
    let asked = false
    for (const batch of batches) {
      const graph = batch[0].startsWith(GRAPH)
      const query = graph ? `subjectDescriptors=${batch.map((id) => encodeURIComponent(id.slice(GRAPH.length))).join(',')}` : `identityIds=${batch.join(',')}`
      // Out of reach: the names shown stay Azure DevOps' own until the next time.
      const found = await client.get(`/_apis/identities?${query}&queryMembership=None`, { host: 'vssps' }).catch(() => null)
      if (!found) continue
      const byId = new Map<string, string>(
        ((found.value ?? []) as any[]).filter(Boolean).map((v) => [graph ? GRAPH + String(v.subjectDescriptor) : String(v.id).toLowerCase(), String(v.providerDisplayName ?? '').trim()])
      )
      for (const id of batch) all[id] = { name: byId.get(id) ?? '', at: now }
      asked = true
    }
    // Written only when something was asked: the app's pages load again each time the database changes.
    if (asked) await db.insert(memory).values({ name: 'people', value: all }).onConflictDoUpdate({ target: memory.name, set: { value: all } })
    const wanted = ids.length ? ids : Object.keys(all)
    return Object.fromEntries(wanted.flatMap((id) => (all[keyOf(id)]?.name ? [[id, all[keyOf(id)].name]] : [])))
  }
}

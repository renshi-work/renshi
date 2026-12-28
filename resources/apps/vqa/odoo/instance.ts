import { fetch, sqlite } from '@renshi/server'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { odooClient, type Known } from './client'
import { memory } from './schema'
import { odooTasks } from './tasks'

/**
 * The one Odoo of the app's process, which server.ts and the agents' tools (`mcp/odoo.ts`) share: both are bundled into
 * one program, so they keep one `who()` and one memory of this Odoo. Nothing here is exported by server.ts but `known`
 * and `remember`, as before.
 */

export const db = drizzle({ client: sqlite })

export async function recall<T>(name: string): Promise<T | undefined> {
  return (await db.select().from(memory).where(eq(memory.name, name)))[0]?.value as T | undefined
}
export async function keep(name: string, value: unknown) {
  await db.insert(memory).values({ name, value }).onConflictDoUpdate({ target: memory.name, set: { value } })
}

/** The generation, version, uid, partner and companies: found once, for the pages, the checks and the tools. */
export const known = () => recall<Known>('known')
export const remember = async (value: Known | null) => (value ? keep('known', value) : db.delete(memory).where(eq(memory.name, 'known')))

export const odoo = odooTasks(odooClient(fetch, { known, remember }))

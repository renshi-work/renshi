import { fetch, notifications, sessions, sqlite } from '@renshi/server'
import { desc, eq, notInArray, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { adoClient, NO_ORG, ORG_HINT, UNSURE } from './client'
import { newsCheck } from './news'
import type { NameStyle } from './names'
import { ownNames } from './people'
import { memory, views as savedViews, workItemSessions } from './schema'
import { workItems } from './work-items'
import { AdoError, DEFAULT_SORT, type Scope, type View } from './types'

const db = drizzle({ client: sqlite })

// ---- the tabs ----

/** The first launch's one view, a start: the user changes it, or deletes it, like any of theirs. */
const STARTER: View = { id: 'mine', name: 'Assigned to me', base: 'all', layout: 'list', group: 'state', hierarchy: false, hidden: [], sort: DEFAULT_SORT, text: '', filters: { assignee: ['me'], state: ['@open'] }, notify: false, position: 0 }

export async function views(): Promise<View[]> {
  const read = () => db.select().from(savedViews).orderBy(savedViews.position)
  let all = await read()
  // Once: a user who deleted every view gets none back.
  const started = (await db.select().from(memory).where(eq(memory.name, 'views-started')))[0]
  if (!started) {
    if (!all.length) await db.insert(savedViews).values(STARTER).onConflictDoNothing()
    await db.insert(memory).values({ name: 'views-started', value: true }).onConflictDoNothing()
    all = await read()
  }
  return all.map(({ adoQuery, ...v }) => ({ ...v, ...(adoQuery && { adoQuery }) }))
}

export async function saveView(view: View) {
  const { id, ...rest } = { ...view, adoQuery: view.adoQuery ?? null }
  await db.insert(savedViews).values({ id, ...rest }).onConflictDoUpdate({ target: savedViews.id, set: rest })
}

export async function removeView(id: string) {
  await db.delete(savedViews).where(eq(savedViews.id, id))
}

export async function orderViews(ids: string[]) {
  for (const [position, id] of ids.entries()) await db.update(savedViews).set({ position }).where(eq(savedViews.id, id))
}

// ---- sessions linked to work items ----

/** Every link, the latest first. */
export function sessionLinks() {
  return db.select().from(workItemSessions).orderBy(desc(workItemSessions.linkedAt))
}

export async function linkSession(itemId: string, sessionId: string) {
  await db.insert(workItemSessions).values({ itemId, sessionId, linkedAt: new Date() }).onConflictDoNothing()
  // The links of sessions deleted since.
  await db.delete(workItemSessions).where(notInArray(workItemSessions.sessionId, sessions().map((s) => s.id)))
}

/** Renshi: a session is on a work item, started on it or given it in a message, wherever that was. Only work items have a key. */
export const onSession = (item: { id?: string; key?: string }, session: { id: string }) => item.id && item.key && linkSession(item.id, session.id)

// ---- the organization and token ----

/** Renshi's check of the organization and token (at install, on Change, at launch). It may run before there is a database. */
export async function checkKeys() {
  try {
    const me = await adoClient(fetch).me()
    return { ok: true, ...(me.org && { account: `dev.azure.com/${me.org}` }), user: me.name }
  } catch (err) {
    // Refused, and the organization may not exist either: said under the token, naming both.
    if (err instanceof AdoError && err.kind === 'auth') return err.message === UNSURE ? { ok: false, line: `${UNSURE}.` } : { ok: false }
    // No organization by that name: often a whole address pasted in, which Renshi puts in the address as it is.
    if (err instanceof AdoError && err.kind === 'missing') return { ok: false, key: 'ADO_ORG', line: `${NO_ORG}. ${ORG_HINT}.` }
    throw err
  }
}

// ---- notifications ----

export { notificationKinds } from './news'
export const notificationQuick = ['start-session']

const client = adoClient(fetch)
const names = ownNames(db, client)
const check = newsCheck(db, client, workItems(client), names)

/** People's own names by identity id (people.ts): those asked, or (none asked) every one kept. */
export const peopleNames = (ids: string[]) => names(ids)

/** What the settings page saved (useStored). Its table is there once a page saved something. */
function stored<T>(name: string, initial: T): T {
  const kept = db.get<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE name = 'vqa_kv'`)
  const row = kept && db.get<{ value: string }>(sql`SELECT value FROM vqa_kv WHERE key = ${name}`)
  return row ? JSON.parse(row.value) : initial
}

export const background = {
  every: '1m',
  // The projects and teams the lists cover; how people's names read (parts.tsx, useNameStyle).
  run: async () => notifications.sync(await check((await views()).filter((v) => v.notify), stored<Scope[]>('scope', []), stored<NameStyle>('names', 'provider')))
}

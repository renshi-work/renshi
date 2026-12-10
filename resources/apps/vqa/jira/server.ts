import { fetch, notifications, sessions, sqlite } from '@renshi/server'
import { and, desc, eq, notInArray, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { jiraClient } from './client'
import { newsCheck } from './news'
import { memory, ticketSessions, views as savedViews } from './schema'
import { jiraTickets } from './tickets'
import { JiraError, type View } from './types'

const db = drizzle({ client: sqlite })

// ---- the tabs ----

const DEFAULTS: View[] = [
  { id: 'sprint', name: 'Active sprint', base: 'sprint', layout: 'columns' },
  { id: 'backlog', name: 'Backlog', base: 'backlog', layout: 'list' },
  { id: 'all', name: 'All tickets', base: 'all', layout: 'list' }
].map((v, position) => ({ ...v, text: '', filters: {}, notify: false, position }) as View)

export async function views(): Promise<View[]> {
  const read = () => db.select().from(savedViews).orderBy(savedViews.position)
  let all = await read()
  if (!all.length) {
    await db.insert(savedViews).values(DEFAULTS).onConflictDoNothing()
    all = await read()
  }
  return all.map(({ jiraFilter, ...v }) => ({ ...v, ...(jiraFilter && { jiraFilter }) }))
}

export async function saveView(view: View) {
  const { id, ...rest } = { ...view, jiraFilter: view.jiraFilter ?? null }
  await db.insert(savedViews).values({ id, ...rest }).onConflictDoUpdate({ target: savedViews.id, set: rest })
}

export async function removeView(id: string) {
  if (!DEFAULTS.some((v) => v.id === id)) await db.delete(savedViews).where(eq(savedViews.id, id))
}

export async function orderViews(ids: string[]) {
  for (const [position, id] of ids.entries()) await db.update(savedViews).set({ position }).where(eq(savedViews.id, id))
}

// ---- sessions linked to tickets ----

/** Every link, the latest first. */
export function sessionLinks() {
  return db.select().from(ticketSessions).orderBy(desc(ticketSessions.linkedAt))
}

export async function linkSession(issueId: string, sessionId: string) {
  await db.insert(ticketSessions).values({ issueId, sessionId, linkedAt: new Date() }).onConflictDoNothing()
  // The links of sessions deleted since.
  await db.delete(ticketSessions).where(notInArray(ticketSessions.sessionId, sessions().map((s) => s.id)))
}

/** Renshi: a session is on a ticket, started on it or given it in a message, wherever that was. Only tickets have a key. */
export const onSession = (item: { id?: string; key?: string }, session: { id: string }) => item.id && item.key && linkSession(item.id, session.id)

export async function unlinkSession(issueId: string, sessionId: string) {
  await db.delete(ticketSessions).where(and(eq(ticketSessions.issueId, issueId), eq(ticketSessions.sessionId, sessionId)))
}

// ---- the token ----

/** Whether the token is one with scopes: both the pages and the checks below find out once. */
export const scoped = async () => !!(await db.select().from(memory).where(eq(memory.name, 'scoped')))[0]?.value

export async function rememberScoped(value: boolean) {
  await db.insert(memory).values({ name: 'scoped', value }).onConflictDoUpdate({ target: memory.name, set: { value } })
}

/** Renshi's check of the site, email and token (at install, on Change, at launch). It may run before there is a database. */
export async function checkKeys() {
  const client = jiraClient(fetch, { scoped: async () => false, remember: () => {} })
  try {
    const me = await client.me()
    return { ok: true, account: new URL(await jiraTickets(client).site()).host, user: me.name }
  } catch (err) {
    if (err instanceof JiraError && err.kind === 'auth') return { ok: false }
    // The address answers, but no Jira is there.
    if (err instanceof JiraError && ['missing', 'other'].includes(err.kind)) return { ok: false, key: 'JIRA_SITE' }
    throw err
  }
}

// ---- notifications ----

export { notificationKinds } from './news'
export const notificationQuick = ['start-session']

const client = jiraClient(fetch, { scoped, remember: rememberScoped })
const check = newsCheck(db, client, jiraTickets(client))

/** The spaces picked on the settings page (useStored). Its table is there once a page saved something. */
function spaces(): string[] {
  const kept = db.get<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE name = 'vqa_kv'`)
  const row = kept && db.get<{ value: string }>(sql`SELECT value FROM vqa_kv WHERE key = 'spaces'`)
  return row ? JSON.parse(row.value) : []
}

export const background = {
  every: '1m',
  run: async () => notifications.sync(await check((await views()).filter((v) => v.notify), spaces()))
}

import { fetch, notifications, sessions, sqlite } from '@renshi/server'
import { and, desc, eq, inArray, lt, notInArray, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { odooClient, type Known } from './client'
import { taskIdOf } from './items'
import { checkKeysWith, describeKeysWith } from './keys'
import { markReadInOdoo, newsCheck, type NewsStore, type Place, type Row } from './news'
import { memory, news, projectFolders, taskSessions, told, views as savedViews } from './schema'
import { odooTasks } from './tasks'
import type { NotificationData, View } from './types'

/** The app's side in Renshi's main process: its database, the key checks, the install dialog's questions, notifications. */

const db = drizzle({ client: sqlite })

// ---- the tabs ----

const DEFAULTS: View[] = (
  [
    { id: 'mine', name: 'My tasks', base: 'mine', layout: 'list', group: 'project' },
    { id: 'board', name: 'Board', base: 'board', layout: 'columns', group: 'none' },
    { id: 'deadlines', name: 'Deadlines', base: 'deadlines', layout: 'list', group: 'deadline' },
    { id: 'all', name: 'All tasks', base: 'all', layout: 'list', group: 'none' }
  ] as const
).map((v, position) => ({ ...v, text: '', filters: {}, notify: false, position }))

/** The tabs in order; the four defaults are written the first time. */
export async function views(): Promise<View[]> {
  const read = () => db.select().from(savedViews).orderBy(savedViews.position)
  let all = await read()
  if (!all.length) {
    await db.insert(savedViews).values(DEFAULTS).onConflictDoNothing()
    all = await read()
  }
  return all
}

export async function saveView(view: View) {
  const { id, ...rest } = view
  await db.insert(savedViews).values({ id, ...rest }).onConflictDoUpdate({ target: savedViews.id, set: rest })
}

/** The defaults cannot be deleted. */
export async function removeView(id: string) {
  if (!DEFAULTS.some((v) => v.id === id)) await db.delete(savedViews).where(eq(savedViews.id, id))
}

export async function orderViews(ids: string[]) {
  for (const [position, id] of ids.entries()) await db.update(savedViews).set({ position }).where(eq(savedViews.id, id))
}

// ---- sessions linked to tasks ----

/** Every link, the latest first. */
export function sessionLinks() {
  return db.select().from(taskSessions).orderBy(desc(taskSessions.linkedAt))
}

export async function linkSession(taskId: number, sessionId: string) {
  await db.insert(taskSessions).values({ taskId, sessionId, linkedAt: new Date() }).onConflictDoNothing()
  // The links of sessions deleted since.
  await db.delete(taskSessions).where(notInArray(taskSessions.sessionId, sessions().map((s) => s.id)))
}

export async function unlinkSession(taskId: number, sessionId: string) {
  await db.delete(taskSessions).where(and(eq(taskSessions.taskId, taskId), eq(taskSessions.sessionId, sessionId)))
}

/**
 * Renshi: a session is on a task, started on it or given it in a message. Only tasks have a key ("#4812"). The session's
 * Renshi project is remembered for the task's Odoo project: the next session on a task of it starts there
 * (`projectFolder`).
 */
export async function onSession(item: { key?: string }, session: { id: string; project?: string }) {
  const taskId = taskIdOf(item)
  if (!taskId) return
  await linkSession(taskId, session.id)
  if (!session.project) return
  const [task] = await read.client.call('project.task', 'read', { ids: [taskId], fields: ['project_id'] }).catch(() => [])
  const odooProject = task?.project_id?.[0]
  if (odooProject) {
    const row = { odooProject, project: session.project, at: new Date() }
    await db.insert(projectFolders).values(row).onConflictDoUpdate({ target: projectFolders.odooProject, set: { project: row.project, at: row.at } })
  }
}

/** The Renshi project (its path) sessions on this Odoo project's tasks start in: `startSession`'s `project`. */
export async function projectFolder(odooProject: number): Promise<string | undefined> {
  return (await db.select().from(projectFolders).where(eq(projectFolders.odooProject, odooProject)))[0]?.project
}

// ---- what the app learnt of this Odoo ----

async function recall<T>(name: string): Promise<T | undefined> {
  return (await db.select().from(memory).where(eq(memory.name, name)))[0]?.value as T | undefined
}
async function keep(name: string, value: unknown) {
  await db.insert(memory).values({ name, value }).onConflictDoUpdate({ target: memory.name, set: { value } })
}

/** The generation, version, uid, partner and companies: found once, for the pages and the checks here. */
export const known = () => recall<Known>('known')
export const remember = async (value: Known | null) => (value ? keep('known', value) : db.delete(memory).where(eq(memory.name, 'known')))

// ---- the keys ----

/** Renshi's check of the address, login, database and key (at install, on Change, at launch). It may run before there is a database. */
export const checkKeys = () => checkKeysWith(fetch)

/** The install dialog's questions once an address is typed (no secret here): which fields, the database, the version. */
export const describeKeys = (values: Record<string, string>) => describeKeysWith(fetch, values)

// ---- notifications ----

export { notificationKinds } from './news'
export const notificationQuick = ['start-session']

const read = odooTasks(odooClient(fetch, { known, remember }))

const store: NewsStore = {
  place: () => recall<Place>('news'),
  keep: (place) => keep('news', place),
  told: async (events) => (await db.select().from(told).where(inArray(told.event, events))).map((t) => t.event),
  tell: async (events, at) => void (await db.insert(told).values(events.map((event) => ({ event, at }))).onConflictDoNothing()),
  rows: async () => (await db.select().from(news).orderBy(desc(news.at))).map((n) => ({ ...(n.notification as Row), read: n.read })),
  save: async (row) => void (await db.insert(news).values({ taskId: row.id, at: row.at, read: row.read, notification: row }).onConflictDoUpdate({ target: news.taskId, set: { at: row.at, read: row.read, notification: row } })),
  forget: async () => {
    await db.delete(news)
    await db.delete(told)
  },
  prune: async (before) => {
    await db.delete(told).where(lt(told.at, before))
    await db.delete(news).where(lt(news.at, before))
  }
}
const check = newsCheck(store, read)

/** The projects picked on the settings page (useStored 'projects'). Its table is there once a page saved something. */
function scope(): number[] {
  const kept = db.get<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE name = 'vqa_kv'`)
  const row = kept && db.get<{ value: string }>(sql`SELECT value FROM vqa_kv WHERE key = 'projects'`)
  return row ? JSON.parse(row.value) : []
}

export const background = {
  every: '1m',
  run: async () => notifications.sync(await check((await views()).filter((v) => v.notify), scope()))
}

type Notified = { id: string; data?: unknown }

export const onNotification = {
  /** Read here: kept, and marked done in Odoo's inbox for a user who uses it. Unread stays in Renshi (Odoo has no way back). */
  read: async (n: Notified, isRead: boolean) => {
    await db.update(news).set({ read: isRead }).where(eq(news.taskId, n.id))
    if (isRead) await markReadInOdoo(read, n.data as NotificationData | undefined)
  }
}

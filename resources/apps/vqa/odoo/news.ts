import type { Domain } from './domain'
import { queryDomain } from './domain'
import { taskItem, taskKey, taskPath } from './items'
import { plainText } from './activity'
import type { Tasks } from './tasks'
import { localDay } from './time'
import type { NotificationData, NotificationKind, Task, View } from './types'

/**
 * What happened in Odoo that concerns the user, worked out every minute (Odoo's own inbox stays empty for everyone
 * whose preference is "Handle by Emails", the default). One notification per task, its latest news:
 *
 * - Mentioned you: a note or a message on a task names the user (`partner_ids`).
 * - New message: a message or an email received on a task the user follows or is assigned to (notes without a
 *   mention are left out).
 * - To-do for you: a to-do planned for the user by someone else; again on the first check of the day it is due.
 * - Assigned to you: someone else added the user to a task (Odoo's "You have been assigned" notice to them).
 * - New in a view: a task entered a view the user asked to be told about.
 *
 * Read: for a user whose Odoo preference is "Handle by Odoo" (`inbox`), what is read in Odoo's inbox is read here, and
 * read here is marked done there (`markRead`); for the others read stays in Renshi.
 */

export const notificationKinds: Record<NotificationKind, { label: string; icon: string; banner?: boolean }> = {
  mention: { label: 'Mentioned you', icon: 'at-sign', banner: true },
  todo: { label: 'To-do for you', icon: 'circle-check' },
  assigned: { label: 'Assigned to you', icon: 'user' },
  message: { label: 'New message', icon: 'message-circle' },
  view: { label: 'New in a view', icon: 'list-filter' }
}
/** The order kinds are listed in, and the one a task's row tells when several happened at the same moment. */
const FIRST = Object.keys(notificationKinds) as NotificationKind[]

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Odoo writes at the end of a transaction: a message dated a moment before the last check may arrive after it. */
const OVERLAP = 2 * MINUTE
/** After Renshi was closed for long. */
const FURTHEST = 7 * DAY
const KEPT = 30 * DAY
export const ROWS = 200
/** Tasks whose whole page goes with their notification, per check. */
const DETAILED = 10
/** A to-do's notice is sent with it: they are a few seconds apart. */
const SAME_MOMENT = 30_000

/** Where the checks are: for whom, since when, until when, what each notifying view held, the to-dos told as due. */
export interface Place {
  who: string
  since: number
  checked: number
  views: Record<string, { domain: string; ids: number[] }>
}

/** A notification as kept and handed to Renshi. */
export interface Row {
  id: string
  kind: NotificationKind
  title: string
  text: string
  key: string
  page: string
  url?: string
  item: ReturnType<typeof taskItem>
  at: number
  read: boolean
  data: NotificationData
}

/** Where the checks keep what they know: server.ts gives its database, a test memory. */
export interface NewsStore {
  place(): Promise<Place | undefined>
  keep(place: Place): Promise<void>
  /** Of these events, those told already. */
  told(events: string[]): Promise<string[]>
  tell(events: string[], at: number): Promise<void>
  rows(): Promise<Row[]>
  save(row: Row): Promise<void>
  /** Another person or another Odoo: nothing of before is theirs. */
  forget(): Promise<void>
  prune(before: number): Promise<void>
}

interface Event {
  /** What it is told once for. */
  id: string
  task: number
  kind: NotificationKind
  at: number
  text: string
  message?: number
  todo?: number
}

const odooDate = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
const msOf = (odoo: string) => Date.parse(`${odoo.replace(' ', 'T')}Z`)
const shorten = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/**
 * A check: `views` = the notifying views, `scope` = the projects picked on the settings page. Returns the list to hand
 * to Renshi (`notifications.sync`), the newest first.
 */
export function newsCheck(store: NewsStore, read: Tasks) {
  const { call } = read.client

  return async function check(views: View[], scope: number[]): Promise<Row[]> {
    const known = await read.client.who()
    const site = await read.site()
    const who = `${site} ${known.uid}`
    const now = Date.now()
    let place = await store.place()
    if (place && place.who !== who) {
      await store.forget()
      place = undefined
    }
    const { since, checked, views: held } = place ?? { since: now, checked: now, views: {} as Place['views'] }
    const after = Math.max(checked - OVERLAP, now - FURTHEST, since)

    const events: Event[] = []
    if (place) {
      events.push(...(await messages(after)), ...(await todos(after, now)), ...(await assigned(after)))
    }
    const holds: Place['views'] = {}
    for (const view of views) {
      const { now: holding, events: came } = await entered(view, scope, held[view.id], after)
      holds[view.id] = holding
      events.push(...came)
    }

    // ---- what is new: one row per task ----
    const ids = events.map((e) => e.id)
    const before = new Set(ids.length ? await store.told(ids) : [])
    const fresh = new Map<number, Event[]>()
    for (const e of events) if (!before.has(e.id)) fresh.set(e.task, [...(fresh.get(e.task) ?? []), e])
    const rows = new Map((await store.rows()).map((r) => [r.id, r]))
    const tasks = new Map((await read.byIds([...fresh.keys()])).map((t) => [t.id, t]))
    let detailed = 0
    for (const [taskId, happened] of fresh) {
      const task = tasks.get(taskId)
      // A task the user may no longer see.
      if (!task) continue
      const row = await toRow(task, happened, rows.get(String(taskId)), detailed++ < DETAILED, site)
      rows.set(row.id, row)
      await store.save(row)
    }
    if (ids.length) await store.tell(ids, now)

    // ---- read in Odoo's inbox ----
    if (known.inbox) for (const row of await readThere([...rows.values()])) await store.save(row)

    const holding = JSON.stringify(holds) !== JSON.stringify(held)
    if (!place || holding || fresh.size || now - checked > OVERLAP) {
      await store.keep({ who, since, checked: now, views: holds })
      await store.prune(now - KEPT)
    }
    return (await store.rows()).slice(0, ROWS)
  }

  // ---- the five kinds ----

  /** Mentions and messages since `after`, by others, on tasks. */
  async function messages(after: number): Promise<Event[]> {
    const { partnerId, uid } = await read.client.who()
    const found: any[] = await call('mail.message', 'search_read', {
      domain: [
        ['model', '=', 'project.task'],
        ['date', '>=', odooDate(after)],
        ['author_id', '!=', partnerId],
        ['message_type', 'in', ['comment', 'email']]
      ],
      fields: ['res_id', 'partner_ids', 'subtype_id', 'author_id', 'body', 'date', 'message_type'],
      order: 'id desc',
      limit: 200
    })
    if (!found.length) return []
    const subtypes = [...new Set(found.flatMap((m) => (m.subtype_id ? [m.subtype_id[0]] : [])))]
    const internal = new Set((await call('mail.message.subtype', 'read', { ids: subtypes, fields: ['internal'] })).filter((s: any) => s.internal).map((s: any) => s.id))
    const taskIds = [...new Set(found.map((m) => m.res_id))]
    // Tasks the user follows or is assigned to.
    const mine = new Set<number>(
      await call('project.task', 'search', {
        domain: ['&', ['id', 'in', taskIds], '|', ['message_partner_ids', 'in', [partnerId]], ['user_ids', 'in', [uid]]] satisfies Domain
      })
    )
    return found.flatMap((m): Event[] => {
      const author = m.author_id ? String(m.author_id[1]).replace(/^.*, /, '') : 'Someone'
      const said = shorten(plainText(m.body || ''), 200)
      const at = msOf(m.date)
      if (m.partner_ids.includes(partnerId)) return [{ id: `message:${m.id}`, task: m.res_id, kind: 'mention', at, text: `${author} mentioned you: ${said}`, message: m.id }]
      const note = m.message_type === 'comment' && m.subtype_id && internal.has(m.subtype_id[0])
      if (note || !mine.has(m.res_id)) return []
      return [{ id: `message:${m.id}`, task: m.res_id, kind: 'message', at, text: `${author}${m.message_type === 'email' ? ' wrote' : ''}: ${said}`, message: m.id }]
    })
  }

  /** To-dos for the user: new ones planned by others, and each on the first check of the day it is due. */
  async function todos(after: number, now: number): Promise<Event[]> {
    const { uid } = await read.client.who()
    const found: any[] = await call('mail.activity', 'search_read', {
      domain: [
        ['res_model', '=', 'project.task'],
        ['user_id', '=', uid]
      ],
      fields: ['res_id', 'create_date', 'create_uid', 'date_deadline', 'summary', 'activity_type_id'],
      limit: 500
    })
    const today = localDay(new Date(now))
    return found.flatMap((a): Event[] => {
      const what = a.summary || a.activity_type_id?.[1] || 'a to-do'
      const out: Event[] = []
      const by = a.create_uid?.[0] !== uid ? String(a.create_uid?.[1] ?? 'Someone') : undefined
      if (by && msOf(a.create_date) >= after) out.push({ id: `todo:${a.id}`, task: a.res_id, kind: 'todo', at: msOf(a.create_date), text: `${by} planned a to-do for you: ${what}`, todo: a.id })
      if (a.date_deadline === today) out.push({ id: `todo:${a.id}:due:${today}`, task: a.res_id, kind: 'todo', at: now, text: `Due today: ${what}`, todo: a.id })
      return out
    })
  }

  /** Odoo's "You have been assigned to …" notices to the user since `after`; a to-do's own notice is told as a to-do. */
  async function assigned(after: number): Promise<Event[]> {
    const { partnerId, uid } = await read.client.who()
    const found: any[] = await call('mail.message', 'search_read', {
      domain: [
        ['model', '=', 'project.task'],
        ['message_type', '=', 'user_notification'],
        ['partner_ids', 'in', [partnerId]],
        ['author_id', '!=', partnerId],
        ['date', '>=', odooDate(after)]
      ],
      fields: ['res_id', 'author_id', 'date'],
      limit: 100
    })
    if (!found.length) return []
    const activities: any[] = await call('mail.activity', 'search_read', {
      domain: [['res_model', '=', 'project.task'], ['res_id', 'in', [...new Set(found.map((m) => m.res_id))]], ['user_id', '=', uid]],
      fields: ['res_id', 'create_date']
    })
    return found.flatMap((m): Event[] => {
      const at = msOf(m.date)
      if (activities.some((a) => a.res_id === m.res_id && Math.abs(msOf(a.create_date) - at) < SAME_MOMENT)) return []
      const by = m.author_id ? String(m.author_id[1]).replace(/^.*, /, '') : 'Someone'
      return [{ id: `assigned:${m.id}`, task: m.res_id, kind: 'assigned', at, text: `${by} assigned this to you`, message: m.id }]
    })
  }

  /** Tasks that came into a view since the last check; a view whose question changed starts over. */
  async function entered(view: View, scope: number[], before: Place['views'][string] | undefined, after: number): Promise<{ now: Place['views'][string]; events: Event[] }> {
    const asker = await read.asker()
    // The deadline buckets move with the day: the view's question is kept as asked.
    const domain = queryDomain(view, scope, asker)
    const key = JSON.stringify([view.base, view.text, view.filters, scope])
    const held: any[] = await call('project.task', 'search_read', { domain, fields: ['write_date', 'write_uid'], order: 'id desc', limit: 500 })
    const now = { domain: key, ids: held.map((t) => t.id).sort((a, b) => a - b) }
    if (before?.domain !== key) return { now, events: [] }
    const came = held.filter((t) => !before.ids.includes(t.id) && msOf(t.write_date) >= after && t.write_uid?.[0] !== asker.uid)
    return { now, events: came.map((t) => ({ id: `view:${view.id}:${t.id}:${t.write_date}`, task: t.id, kind: 'view', at: msOf(t.write_date), text: `New in ${view.name}` })) }
  }

  // ---- rows ----

  async function toRow(task: Task, happened: Event[], was: Row | undefined, whole: boolean, site: string): Promise<Row> {
    // A mention first; else the latest.
    const [told] = [...happened].sort((a, b) => Number(b.kind === 'mention') - Number(a.kind === 'mention') || b.at - a.at || FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind))
    const detail = whole ? await read.task(task.id).catch(() => undefined) : undefined
    const at = Math.max(...happened.map((e) => e.at), was?.at ?? 0)
    // Still unread: what it was about stays with it, for Odoo's inbox.
    const messages = [...new Set([...(was && !was.read ? was.data.messages : []), ...happened.flatMap((e) => (e.message ? [e.message] : []))])]
    // Where the task's page opens: the comment, the to-do, the line of History (task.tsx).
    const query = told.message && told.kind !== 'assigned' ? `?comment=${told.message}` : told.todo ? `?todo=${told.todo}` : told.kind === 'assigned' ? `?history=${told.message}` : ''
    return {
      id: String(task.id),
      kind: told.kind,
      title: task.title,
      text: told.text,
      key: taskKey(task.id),
      page: taskPath(task.id) + query,
      url: `${site}/mail/view?model=project.task&res_id=${task.id}`,
      item: taskItem(detail ?? task, detail),
      at,
      read: false,
      data: { task: task.id, messages, ...(told.todo && { todo: told.todo }) }
    }
  }

  /** Rows whose messages are all read in Odoo's inbox, now read here. */
  async function readThere(rows: Row[]): Promise<Row[]> {
    const unread = rows.filter((r) => !r.read && r.data.messages.length)
    if (!unread.length) return []
    const { partnerId } = await read.client.who()
    const notes: any[] = await call('mail.notification', 'search_read', {
      domain: [['res_partner_id', '=', partnerId], ['mail_message_id', 'in', unread.flatMap((r) => r.data.messages)], ['notification_type', '=', 'inbox']],
      fields: ['mail_message_id', 'is_read']
    })
    const isRead = new Map<number, boolean>(notes.map((n) => [n.mail_message_id[0], !!n.is_read]))
    // A message with no notice in the inbox (a message the user follows without being named) says nothing.
    return unread.filter((r) => r.data.messages.some((m) => isRead.has(m)) && r.data.messages.every((m) => isRead.get(m) ?? true)).map((r) => ({ ...r, read: true }))
  }
}

/** Marks what a notification is about read in Odoo's inbox (for `inbox` users; Odoo has no way back to unread). */
export async function markReadInOdoo(read: Tasks, data: NotificationData | undefined) {
  const known = await read.client.who()
  if (!known.inbox || !data?.messages.length) return
  await read.client.call('mail.message', 'set_message_done', { ids: data.messages })
}

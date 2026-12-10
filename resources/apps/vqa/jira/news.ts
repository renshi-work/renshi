import { desc, eq, inArray, lt } from 'drizzle-orm'
import type { drizzle } from 'drizzle-orm/node-sqlite'
import { adfLines, mentions, shorten } from './adf'
import { enc, type Client } from './client'
import { ticketItem, ticketPath } from './items'
import { both, isIn } from './jql'
import { memory, news, told } from './schema'
import { changedTo, toPerson, toType, type Tickets } from './tickets'
import { JiraError, type Adf, type Person, type Ticket, type View } from './types'

/** What happened in Jira that concerns the user. Jira keeps no such list: the tickets that changed are read for it. */

export const notificationKinds = {
  mention: { label: 'Mentioned you', icon: 'at-sign' },
  assigned: { label: 'Assigned to you', icon: 'user' },
  view: { label: 'New in a view', icon: 'list-filter' },
  bug: { label: 'Your bug changed status', icon: 'bug' },
  comment: { label: 'Comment on your ticket', icon: 'message-circle' }
}
type Kind = keyof typeof notificationKinds
/** The one a ticket's row tells when several happened at once. */
const FIRST = Object.keys(notificationKinds) as Kind[]

interface Event {
  /** What it is told once for. */
  id: string
  ticketId: string
  kind: Kind
  at: number
  text: string
  comment?: string
}

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Jira's search takes a while to know of a change. */
const OVERLAP = 10 * MINUTE
/** After Renshi was closed for long. */
const FURTHEST = 7 * DAY
const KEPT = 30 * DAY
const ROWS = 200
/** Tickets whose whole text goes with their notification, per check: one request or two each. */
const DETAILED = 10

/** Where the checks are: `who` they are for, since when, until when, and what each view held. */
interface Place {
  who: string
  since: number
  checked: number
  views: Record<string, { jql: string; ids: string[] }>
}

export function newsCheck(db: ReturnType<typeof drizzle>, client: Client, read: Tickets) {
  const { get } = client

  async function place(): Promise<Place | undefined> {
    return (await db.select().from(memory).where(eq(memory.name, 'news')))[0]?.value as Place | undefined
  }
  const keep = (value: Place) => db.insert(memory).values({ name: 'news', value }).onConflictDoUpdate({ target: memory.name, set: { value } })

  /** The tickets a query finds that changed since the last check, with their changes and comments. */
  async function changed(jql: string, minutes: number): Promise<any[]> {
    const f = await read.fields()
    const fields = ['summary', 'status', 'issuetype', 'assignee', 'reporter', 'creator', 'parent', 'project', 'created', 'updated', 'description', 'comment', ...f.points]
    return read.allIssues(`${both(jql, `updated >= "-${minutes}m"`)} ORDER BY updated DESC`, 200, { fields, expand: 'changelog' })
  }

  /** Its latest comments: a search may leave some out. */
  async function comments(issue: any): Promise<any[]> {
    const { comments = [], total = 0 } = issue.fields.comment ?? {}
    return total > comments.length ? (await get(`/rest/api/3/issue/${enc(issue.key)}/comment?orderBy=-created&maxResults=50`)).comments : comments
  }
  async function histories(issue: any): Promise<any[]> {
    const { histories = [], total = 0 } = issue.changelog ?? {}
    return total > histories.length ? (await get(`/rest/api/3/issue/${enc(issue.key)}/changelog?startAt=${Math.max(0, total - 50)}&maxResults=50`)).values : histories
  }

  async function eventsOf(issue: any, me: Person, since: number): Promise<Event[]> {
    const v = issue.fields
    const events: Event[] = []
    const tell = (kind: Kind, id: string, by: any, when: string, text: string, comment?: string) => {
      const at = Date.parse(when)
      if (at > since && by?.accountId !== me.id) events.push({ id, ticketId: issue.id, kind, at, text: `${toPerson(by)?.name ?? 'Someone'} ${text}`, comment })
    }
    const mine = [v.assignee?.accountId, v.reporter?.accountId].includes(me.id)
    const said = (body: Adf | null) => shorten(adfLines(body).join(' '), 200)

    for (const c of await comments(issue)) {
      const named = mentions(c.body, me.id)
      if (named || mine) tell(named ? 'mention' : 'comment', `comment:${c.id}`, c.author, c.created, `${named ? 'mentioned you' : 'commented'}: ${said(c.body)}`, String(c.id))
    }
    const changes = await histories(issue)
    const inText = mentions(v.description, me.id)
    if (inText) tell('mention', `description:${issue.id}`, v.creator, v.created, 'mentioned you in the description')
    if (v.assignee?.accountId === me.id && !changes.some((h) => h.items.some((i: any) => i.field === 'assignee'))) tell('assigned', `created:${issue.id}`, v.creator, v.created, 'assigned this to you')
    for (const h of changes) {
      for (const i of h.items) {
        if (i.field === 'description' && inText && !String(i.fromString ?? '').includes(me.id)) tell('mention', `description:${issue.id}`, h.author, h.created, 'mentioned you in the description')
        if (i.field === 'assignee' && i.to === me.id) tell('assigned', `change:${h.id}`, h.author, h.created, 'assigned this to you')
        if (i.field === 'status' && v.reporter?.accountId === me.id && toType(v.issuetype).kind === 'bug') {
          tell('bug', `change:${h.id}`, h.author, h.created, `moved your bug to ${changedTo(i) ?? 'another status'}`)
        }
      }
    }
    return events
  }

  /** Tickets that came into a view since the last check; a view whose question changed starts over. */
  async function entered(view: View, spaces: string[], before: Place['views'][string] | undefined, after: number): Promise<{ now: Place['views'][string]; issues: any[] }> {
    const jql = (await read.viewJql(view, spaces)) ?? ''
    const held = jql ? await read.allIssues(`${jql} ORDER BY created DESC`, 500, { fields: ['updated'] }) : []
    const now = { jql, ids: held.map((i) => i.id).sort() }
    if (before?.jql !== jql) return { now, issues: [] }
    // One that was there all along may surface at the end of a long list.
    const came = held.filter((i) => !before.ids.includes(i.id) && Date.parse(i.fields.updated) > after)
    return { now, issues: came.length ? await read.allIssues(isIn('issuekey', came.slice(0, 50).map((i) => i.key)), 50, { expand: 'changelog' }) : [] }
  }

  /** The notifications as they stand now, for views that tell of new tickets and the spaces they cover. */
  return async function check(views: View[], spaces: string[]) {
    // Asked for real: a token that expired would otherwise look like a Jira where nothing happens.
    const me = await client.me(true)
    const who = `${await read.site()} ${me.id}`
    const now = Date.now()
    let known = await place()
    if (known && known.who !== who) {
      // Another site or another person: what was told is not theirs.
      await db.delete(news)
      await db.delete(told)
      known = undefined
    }
    const { since, checked, views: held } = known ?? { since: now, checked: now, views: {} as Place['views'] }
    const after = Math.max(checked - OVERLAP, now - FURTHEST)

    const issues = new Map<string, any>()
    const events: Event[] = []
    if (known) {
      const minutes = Math.ceil((now - after) / MINUTE)
      // Both asked at once, both awaited together: when Jira is out of reach, neither failure is left unheard.
      const [own, named] = await Promise.all([
        changed('(assignee = currentUser() OR reporter = currentUser())', minutes),
        // Not every Jira may take the question about mentions: the rest is told all the same.
        changed('(comment ~ currentUser() OR description ~ currentUser())', minutes).catch((err) => {
          if (err instanceof JiraError && err.kind === 'refused') return []
          throw err
        })
      ])
      for (const issue of [...own, ...named]) issues.set(issue.id, issue)
      events.push(...(await read.each([...issues.values()], (i) => eventsOf(i, me, Math.max(since, after)))).flat())
    }

    const holds: Place['views'] = {}
    for (const view of views) {
      const { now: holding, issues: came } = await entered(view, spaces, held[view.id], after)
      holds[view.id] = holding
      for (const issue of came) {
        const last = (await histories(issue)).sort((a, b) => Date.parse(b.created) - Date.parse(a.created))[0]
        const by = last ? last.author : issue.fields.reporter
        if (by?.accountId === me.id) continue
        issues.set(issue.id, issue)
        events.push({ id: `view:${view.id}:${issue.id}:${issue.fields.updated}`, ticketId: issue.id, kind: 'view', at: now, text: `New in ${view.name}` })
      }
    }

    const ids = events.map((e) => e.id)
    const before = new Set(ids.length ? (await db.select().from(told).where(inArray(told.event, ids))).map((t) => t.event) : [])
    const fresh = new Map<string, Event[]>()
    for (const e of events) if (!before.has(e.id)) fresh.set(e.ticketId, [...(fresh.get(e.ticketId) ?? []), e])

    const f = await read.fields()
    let detailed = 0
    for (const [ticketId, happened] of fresh) {
      const ticket = read.toTicket(issues.get(ticketId), f)
      const notification = await row(ticket, happened, detailed++ < DETAILED)
      await db.insert(news).values({ ticketId, at: notification.at, notification }).onConflictDoUpdate({ target: news.ticketId, set: { at: notification.at, notification } })
      await db.insert(told).values(happened.map((e) => ({ event: e.id, at: now }))).onConflictDoNothing()
    }

    // Written only when there is something to keep: the app's pages load again each time the database changes.
    const holding = JSON.stringify(holds) !== JSON.stringify(held)
    if (!known || holding || fresh.size || now - checked > OVERLAP / 2) {
      await keep({ who, since, checked: now, views: holds })
      await db.delete(told).where(lt(told.at, now - KEPT))
      await db.delete(news).where(lt(news.at, now - KEPT))
    }
    return (await db.select().from(news).orderBy(desc(news.at)).limit(ROWS)).map((n) => n.notification as Awaited<ReturnType<typeof row>>)
  }

  async function row(ticket: Ticket, happened: Event[], whole: boolean) {
    const [told] = [...happened].sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind) || b.at - a.at)
    // Without its text it is still news.
    const detail = whole ? await read.ticket(ticket.key).catch(() => undefined) : undefined
    return {
      id: ticket.id,
      kind: told.kind,
      key: ticket.key,
      title: ticket.title,
      text: told.text,
      page: ticketPath(ticket.key) + (told.comment ? `?comment=${told.comment}` : ''),
      url: `${await read.site()}/browse/${ticket.key}`,
      item: ticketItem(detail ?? ticket, detail),
      at: Math.max(...happened.map((e) => e.at))
    }
  }
}

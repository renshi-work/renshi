import { desc, eq, inArray, lt } from 'drizzle-orm'
import type { drizzle } from 'drizzle-orm/node-sqlite'
import { enc, type Client } from './client'
import { htmlToText, itemKey, itemPath, shorten, workItemItem } from './items'
import { memory, news, told } from './schema'
import type { NameStyle } from './names'
import { select } from './wiql'
import { toPerson, type WorkItems } from './work-items'
import type { Person, Scope, View, WorkItem } from './types'

/** What happened in Azure DevOps that concerns the user. Its own notifications are emails: the work items that changed are read for them. */

export const notificationKinds = {
  mention: { label: 'Mentioned you', icon: 'at-sign' },
  assigned: { label: 'Assigned to you', icon: 'user' },
  comment: { label: 'Comment on your item', icon: 'message-circle' },
  bug: { label: 'Your bug changed state', icon: 'bug' },
  view: { label: 'New in a tab', icon: 'list-filter' }
}
type Kind = keyof typeof notificationKinds
/** The one a work item's row tells when several happened at once. */
const FIRST = Object.keys(notificationKinds) as Kind[]

interface Event {
  /** What it is told once for. */
  id: string
  itemId: number
  kind: Kind
  at: number
  text: string
  /** Who did it: the text says it after their name. */
  by?: Person | null
  comment?: number
}

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** A change may take a moment to reach WIQL. */
const OVERLAP = 5 * MINUTE
/** After Renshi was closed for long. */
const FURTHEST = 7 * DAY
const KEPT = 30 * DAY
const ROWS = 200
/** Work items read in full per check: a few requests each. */
const READ = 40
/** Work items whose whole text goes with their notification, per check. */
const DETAILED = 10

/** Where the checks are: `who` they are for, since when, until when, and what each view held. */
interface Place {
  who: string
  since: number
  checked: number
  views: Record<string, { question: string; ids: number[] }>
}

export function newsCheck(db: ReturnType<typeof drizzle>, client: Client, read: WorkItems, ownNames: (ids: string[]) => Promise<Record<string, string>>) {
  const { get } = client

  async function place(): Promise<Place | undefined> {
    return (await db.select().from(memory).where(eq(memory.name, 'news')))[0]?.value as Place | undefined
  }
  const keep = (value: Place) => db.insert(memory).values({ name: 'news', value }).onConflictDoUpdate({ target: memory.name, set: { value } })

  const isMe = (p: any, me: Person) => !!p && (p.id === me.id || (typeof p.uniqueName === 'string' && p.uniqueName.toLowerCase() === me.unique.toLowerCase()))

  /** Its latest updates: who changed what, and when. */
  async function updates(item: WorkItem): Promise<any[]> {
    const skip = Math.max(0, item.rev - 30)
    return (await get(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/updates?$top=50&$skip=${skip}`)).value ?? []
  }

  async function eventsOf(item: WorkItem, me: Person, since: number, mentioned: boolean): Promise<Event[]> {
    const events: Event[] = []
    const tell = (kind: Kind, id: string, by: any, when: string | undefined, text: string, comment?: number) => {
      const at = Date.parse(when ?? '')
      if (at > since && !isMe(by, me)) events.push({ id, itemId: item.id, kind, at, text, by: toPerson(by), ...(comment && { comment }) })
    }
    const mine = item.assignee?.id === me.id || item.createdBy?.id === me.id
    const mention = new RegExp(`data-vss-mention="version:2\\.0,${me.id.replace(/[^\w-]/g, '')}"`, 'i')

    if (mine || mentioned) {
      const { comments } = await read.comments(item)
      for (const c of comments) {
        const named = mention.test(c.html)
        if (named || mine) tell(named ? 'mention' : 'comment', `comment:${item.id}:${c.id}`, c.who && { id: c.who.id, uniqueName: c.who.unique, displayName: c.who.name }, c.at, `${named ? 'mentioned you' : 'commented'}: ${shorten(htmlToText(c.html), 200)}`, c.id)
      }
    }
    for (const u of await updates(item)) {
      const f = u.fields ?? {}
      const when = f['System.ChangedDate']?.newValue ?? u.revisedDate
      if (f['System.AssignedTo'] && isMe(f['System.AssignedTo'].newValue, me)) tell('assigned', `update:${item.id}:${u.id}`, u.revisedBy, when, 'assigned this to you')
      if (f['System.State'] && item.type.kind === 'bug' && item.createdBy?.id === me.id && u.rev > 1) tell('bug', `update:${item.id}:${u.id}`, u.revisedBy, when, `moved your bug to ${f['System.State'].newValue ?? 'another state'}`)
    }
    return events
  }

  /** The notifications as they stand now, for views that tell of new work items and the projects they cover. */
  return async function check(views: View[], scope: Scope[], names: NameStyle) {
    // Asked for real: a token that expired would otherwise look like an organization where nothing happens.
    const me = await client.me(true)
    const who = `${me.org} ${me.id}`
    const now = Date.now()
    let known = await place()
    if (known && known.who !== who) {
      // Another organization or another person: what was told is not theirs.
      await db.delete(news)
      await db.delete(told)
      known = undefined
    }
    const { since, checked, views: held } = known ?? { since: now, checked: now, views: {} as Place['views'] }
    const after = Math.max(checked - OVERLAP, now - FURTHEST)
    const from = `'${new Date(after).toISOString()}'`

    const items = new Map<number, WorkItem>()
    const events: Event[] = []
    if (known) {
      // Both asked at once, both awaited together: when Azure DevOps is out of reach, neither failure is left unheard.
      const [own, named] = await Promise.all([
        read.wiql(select(`([System.AssignedTo] = @Me OR [System.CreatedBy] = @Me) AND [System.ChangedDate] >= ${from}`), 200),
        read.wiql(select(`[System.Id] IN (@RecentMentions) AND [System.ChangedDate] >= ${from}`), 200)
      ])
      const loaded = await read.load([...new Set([...own, ...named])].slice(0, READ))
      for (const item of loaded) items.set(item.id, item)
      events.push(...(await read.each(loaded, (i) => eventsOf(i, me, Math.max(since, after), named.includes(i.id)))).flat())
    }

    const holds: Place['views'] = {}
    if (scope.length)
      for (const view of views) {
        const holding = await read.viewIds(view, scope)
        holds[view.id] = { question: holding.question, ids: [...holding.ids].sort((a, b) => a - b) }
        const before = held[view.id]
        if (!before || before.question !== holding.question) continue
        const came = holding.ids.filter((id) => !before.ids.includes(id)).slice(0, 50)
        for (const item of await read.load(came)) {
          // One the user just made is no news to them.
          if (item.createdBy?.id === me.id && Date.parse(item.created) > after) continue
          items.set(item.id, item)
          events.push({ id: `view:${view.id}:${item.id}:${item.changed}`, itemId: item.id, kind: 'view', at: now, text: `New in ${view.name}` })
        }
      }

    const ids = events.map((e) => e.id)
    const before = new Set(ids.length ? (await db.select().from(told).where(inArray(told.event, ids))).map((t) => t.event) : [])
    const fresh = new Map<number, Event[]>()
    for (const e of events) if (!before.has(e.id)) fresh.set(e.itemId, [...(fresh.get(e.itemId) ?? []), e])

    // Who did it, named as the settings say.
    const theirs = names === 'custom' ? {} : await ownNames([...fresh.values()].flat().flatMap((e) => (e.by ? [e.by.id] : [])))
    const said = (e: Event): Event => (e.by === undefined ? e : { ...e, text: `${e.by ? theirs[e.by.id] || e.by.name : 'Someone'} ${e.text}` })
    let detailed = 0
    for (const [itemId, happened] of fresh) {
      const item = items.get(itemId)
      if (!item) continue
      const notification = await row(item, happened.map(said), detailed++ < DETAILED, me.org)
      await db.insert(news).values({ itemId: String(itemId), at: notification.at, notification }).onConflictDoUpdate({ target: news.itemId, set: { at: notification.at, notification } })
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

  async function row(item: WorkItem, happened: Event[], whole: boolean, org: string) {
    const [first] = [...happened].sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind) || b.at - a.at)
    // Without its text it is still news.
    const detail = whole ? await read.item(item.id).catch(() => undefined) : undefined
    return {
      id: String(item.id),
      kind: first.kind,
      key: itemKey(item.id),
      title: item.title,
      text: first.text,
      page: itemPath(item.id) + (first.comment ? `?comment=${first.comment}` : ''),
      url: detail?.url ?? `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(item.project)}/_workitems/edit/${item.id}`,
      item: workItemItem(detail ?? item, detail),
      at: Math.max(...happened.map((e) => e.at))
    }
  }
}

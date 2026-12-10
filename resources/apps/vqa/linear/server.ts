import { fetch, notifications, sessions, sqlite } from '@renshi/server'
import { and, desc, eq, notInArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { DOCUMENTS, INBOX, merged, notification, type Data } from './inbox'
import { linear } from './issue'
import { issueSessions } from './schema'

const db = drizzle({ client: sqlite })

/** Every link, the latest first. */
export function sessionLinks() {
  return db.select().from(issueSessions).orderBy(desc(issueSessions.linkedAt))
}

export async function linkSession(issueId: string, sessionId: string) {
  await db.insert(issueSessions).values({ issueId, sessionId, linkedAt: new Date() }).onConflictDoNothing()
  // The links of sessions deleted since.
  await db.delete(issueSessions).where(notInArray(issueSessions.sessionId, sessions().map((s) => s.id)))
}

/** Renshi: a session is on an issue, started on it or given it in a message, wherever that was. */
export const onSession = (item: { id?: string }, session: { id: string }) => item.id && linkSession(item.id, session.id)

export async function unlinkSession(issueId: string, sessionId: string) {
  await db.delete(issueSessions).where(and(eq(issueSessions.issueId, issueId), eq(issueSessions.sessionId, sessionId)))
}

/** Renshi's check of a Linear API key (at install, on Change, at launch): whose key it is, or refused. */
export async function checkKey(_name: string, value: string) {
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { Authorization: value, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '{ viewer { name organization { name } } }' })
  })
  if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false }
  const json = await res.json()
  const viewer = json?.data?.viewer
  if (!viewer) return { ok: false }
  return { ok: true, account: viewer.organization?.name, user: viewer.name }
}

// ---- Linear's inbox in Renshi's Notifications ----

export { notificationKinds } from './inbox'

const gql = linear(fetch)

/** Every minute: the inbox as Linear has it, without what was deleted or is snoozed there. */
export const background = { every: '1m', run: checkInbox }

async function checkInbox() {
  const inbox: any[] = []
  let after: string | null = null
  do {
    const { inboxNotifications: page }: any = await gql(INBOX, { after })
    inbox.push(...page.nodes)
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
  } while (after && inbox.length < 200)

  const ids = [...new Set(inbox.filter((n) => n.type.startsWith('document') && !n.document).map((n) => n.about))].filter(Boolean).slice(0, 50)
  const documents = ids.length ? (await gql(DOCUMENTS, { ids })).documents.nodes : []
  const named = new Map<string, { title: string; url: string }>(documents.map((d: any) => [d.id, d]))
  notifications.sync(merged(inbox.map((n) => notification(n, named))))
}

type Notified = { data?: unknown }

/** One change on everything Linear groups under a notification. Throws when Linear does not take it: Renshi puts the row back. */
async function change(n: Notified, mutation: string, variables: Record<string, unknown> = {}) {
  for (const id of (n.data as Data).groups) {
    const done = await gql(mutation, { input: { id }, ...variables })
    if (!Object.values<any>(done).every((r) => r?.success)) throw new Error('Linear refused the change')
  }
}

const UNREAD = 'notificationMarkUnreadAll(input: $input) { success }'
const READ = 'notificationMarkReadAll(input: $input, readAt: $at) { success }'

export const onNotification = {
  read: (n: Notified, read: boolean) =>
    read
      ? // Read before it was snoozed: unread first, so that Linear notes it was read again.
        change(n, `mutation($input: NotificationEntityInput!, $at: DateTime!) { ${(n.data as Data).returned ? UNREAD : ''} ${READ} }`, { at: new Date().toISOString() })
      : change(n, `mutation($input: NotificationEntityInput!) { ${UNREAD} }`),
  // "Archive" is what Linear's own app calls delete.
  delete: (n: Notified) => change(n, 'mutation($input: NotificationEntityInput!) { notificationArchiveAll(input: $input) { success } }')
}

export const notificationQuick = ['start-session']

/** Three hours from now, tomorrow at 9:00, Monday at 9:00. */
function snoozedUntil(option?: string) {
  const at = new Date()
  if (option === 'today') at.setHours(at.getHours() + 3)
  else {
    at.setDate(at.getDate() + (option === 'week' ? (8 - at.getDay()) % 7 || 7 : 1))
    at.setHours(9, 0, 0, 0)
  }
  return at.toISOString()
}

export const notificationActions = [
  {
    id: 'snooze',
    label: 'Snooze',
    icon: 'clock',
    key: 'H',
    options: [
      { id: 'today', label: 'Later today' },
      { id: 'tomorrow', label: 'Tomorrow' },
      { id: 'week', label: 'Next week' }
    ],
    run: (n: Notified, option?: string) =>
      change(n, 'mutation($input: NotificationEntityInput!, $until: DateTime!) { notificationSnoozeAll(input: $input, snoozedUntilAt: $until) { success } }', { until: snoozedUntil(option) }),
    then: 'gone'
  }
]

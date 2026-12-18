import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { ChatId } from '../../../shared/core/ids'
import {
  matchesFilter,
  NO_FILTER,
  notificationKindKey,
  type AppNotification,
  type NotificationAction,
  type NotificationApp,
  type NotificationFilter,
  type NotificationView
} from '../shared'
import { notificationsClient, appsClient } from './client'
import { notifications, previewNotifications } from './use-notifications'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { notificationsApps, type AppObject } from './apps'

// ---- the Notifications screen, kept while Renshi runs: "Back to Notifications" finds it as it was ----

export interface NotificationsPlace {
  /** The open one; with several selected, the one a range (Shift) starts from. */
  selected: string | null
  /** Several selected, as in any list: ⌘A, Shift or ⌘ with a click, Shift with the arrows. */
  together: string[]
  /** Where the last range ended: the arrows go on from there. */
  lead: string | null
  /** The tab: a predefined filter's id or a saved view's. */
  view: string
  /** What the list is narrowed to now: the tab's filter, until the user changes it. */
  filter: NotificationFilter
  /** The search field shows, though nothing is typed. */
  searching: boolean
}

/** Where the screen starts: what is not archived. */
export const INBOX_VIEW = 'inbox'
/** Everything, archived ones marked: picking it keeps the open one. */
export const ALL_VIEW = 'all'
export const ARCHIVED_VIEW = 'archived'
const ALL_FILTER: NotificationFilter = { ...NO_FILTER, archived: 'any' }
const START: NotificationsPlace = { selected: null, together: [], lead: null, view: INBOX_VIEW, filter: NO_FILTER, searching: false }
let place = START
const listeners = new Set<() => void>()

export function setNotificationsPlace(patch: Partial<NotificationsPlace>) {
  place = { ...place, ...patch }
  for (const l of listeners) l()
}

/** Inbox, on one notification (a banner's click) or none (the sidebar row); All when that one is archived. */
export function openNotifications(selected: string | null = null) {
  const archived = !!selected && notifications().items.some((n) => n.id === selected && n.archived)
  setNotificationsPlace({ ...START, selected, ...(archived && { view: ALL_VIEW, filter: ALL_FILTER }) })
}

/** The place now, outside React. */
export const notificationsPlace = () => place

export const useNotificationsPlace = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => place
  )

// ---- filters ----

const MENTION = 'mention'

/** The kinds the installed apps declare, by name: two apps' "Comments" are one choice. */
export function kindChoices(apps: NotificationApp[]): { label: string; keys: string[] }[] {
  const choices = new Map<string, string[]>()
  for (const { app, kinds } of apps) for (const k of kinds) choices.set(k.label, [...(choices.get(k.label) ?? []), notificationKindKey(app, k.id)])
  return [...choices].map(([label, keys]) => ({ label, keys }))
}

/** Inbox, All, Unread, Mentions when an app has them, and Archived: before the saved views, never renamed or deleted. */
export function predefinedViews(apps: NotificationApp[]): NotificationView[] {
  const mentions = apps.flatMap(({ app, kinds }) => kinds.filter((k) => k.id === MENTION).map((k) => notificationKindKey(app, k.id)))
  return [
    { id: INBOX_VIEW, name: 'Inbox', filter: NO_FILTER },
    { id: ALL_VIEW, name: 'All', filter: ALL_FILTER },
    { id: 'unread', name: 'Unread', filter: { ...NO_FILTER, unread: true } },
    ...(mentions.length ? [{ id: 'mentions', name: 'Mentions', filter: { ...NO_FILTER, kinds: mentions } }] : []),
    { id: ARCHIVED_VIEW, name: 'Archived', filter: { ...NO_FILTER, archived: 'only' } }
  ]
}

/** A tab's count: unread ones, but none on Unread (its list says it), All and Archived. */
export const tabCount = (view: NotificationView, items: AppNotification[], apps: NotificationApp[]): number =>
  [ALL_VIEW, 'unread', ARCHIVED_VIEW].includes(view.id) ? 0 : unreadCount(items.filter((n) => matchesFilter(n, view.filter, appNameOf(apps, n.app))))

const normal = (f: NotificationFilter) => JSON.stringify([f.query.trim(), f.unread, [...f.apps].sort(), [...f.kinds].sort(), f.archived ?? ''])
export const sameFilter = (a: NotificationFilter, b: NotificationFilter) => normal(a) === normal(b)

export const toggled = (list: string[], values: string[]) =>
  values.every((v) => list.includes(v)) ? list.filter((v) => !values.includes(v)) : [...new Set([...list, ...values])]

export const appNameOf = (apps: NotificationApp[], id: string) => apps.find((a) => a.app === id)?.name ?? id.split('/').pop()!

/** The name a new view starts with: "Comments · Linear". */
export function suggestedViewName(apps: NotificationApp[], filter: NotificationFilter): string {
  const parts = [
    ...kindChoices(apps).filter((c) => c.keys.some((k) => filter.kinds.includes(k))).map((c) => c.label),
    ...filter.apps.map((id) => appNameOf(apps, id)),
    ...(filter.unread ? ['Unread'] : []),
    ...(filter.query.trim() ? [filter.query.trim()] : [])
  ]
  // One of the archive always says so: it is told apart from its Inbox twin.
  const archived = filter.archived === 'only' ? ['Archived'] : []
  return [...parts.slice(0, 2 - archived.length), ...archived].join(' · ') || 'View'
}

/** What the list shows. With unread ones only, the selected ones stay until others are. */
export function shownNotifications(items: AppNotification[], apps: NotificationApp[], { filter, selected, together }: NotificationsPlace): AppNotification[] {
  const stay = new Set([selected, ...together])
  return items.filter((n) => matchesFilter(n, stay.has(n.id) ? { ...filter, unread: false } : filter, appNameOf(apps, n.app)))
}

export const unreadCount = (items: AppNotification[]) => items.filter((n) => !n.read).length

/** How many are unread, as the bell's name says it: past 99 it reads "99+". */
export const unreadLabel = (count: number): string => (count > 99 ? '99+' : String(count))

// ---- time ----

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

/** "now", "2m", "3h", "Yesterday", "18 Nov". */
export function notificationAge(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const day = new Date(at).toDateString()
  if (day === new Date(now).toDateString()) return `${Math.floor(minutes / 60)}h`
  return day === new Date(now - 24 * 3600_000).toDateString() ? 'Yesterday' : dateFormat.format(at)
}

// ---- what the user does with them: here at once, then in their service ----

/** "Linear", "Linear and Deploy watch". */
export function serviceNames(list: AppNotification[]): string {
  const apps = [...notifications().apps, ...previewNotifications().apps]
  const names = [...new Set(list.map((n) => appNameOf(apps, n.app)))]
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '')
}

/** What a service refuses comes back to the list (main does that), and a toast offers to try again. */
async function change(list: AppNotification[], words: (what: string) => string, run: () => Promise<number>) {
  if (!list.length) return
  const refused = await run().catch(() => list.length)
  if (!refused) return
  toast(`Could not ${words(refused > 1 ? 'these' : 'this')} in ${serviceNames(list)}`, {
    toasterId: RENSHI_TOASTER,
    action: { label: 'Try again', onClick: () => void change(list, words, run) }
  })
}

const ids = (list: AppNotification[]) => list.map((n) => n.id)

export const markRead = (list: AppNotification[], read: boolean) =>
  change(list, (what) => `mark ${what} as ${read ? 'read' : 'unread'}`, () => notificationsClient.mark(ids(list), read))

/** Archive reads them in their service (what it may refuse); Unarchive tells no service. */
export const archiveNotifications = (list: AppNotification[], archived: boolean) =>
  change(list, (what) => `mark ${what} as read`, () => notificationsClient.archive(ids(list), archived))

/** What Archive all read takes: those shown that are read and not archived yet. */
export const archivableRead = (shown: AppNotification[]) => shown.filter((n) => n.read && !n.archived)

export const deleteNotifications = (list: AppNotification[]) => change(list, (what) => `delete ${what}`, () => notificationsClient.delete(ids(list)))

export const runAction = (list: AppNotification[], action: NotificationAction, option?: string) =>
  change(list, (what) => `${action.label.toLowerCase()} ${what}`, () => notificationsClient.runAction(ids(list), action.id, option))

const objects = (list: AppNotification[]): AppObject[] =>
  list.flatMap((n) => (n.item ? [{ ...n.item, source: notificationsApps().sourceOf(n.installation) }] : []))

/** Into a chat's message, without leaving the list. */
export async function attachNotifications(list: AppNotification[], chat: ChatId, name: string) {
  try {
    for (const object of objects(list)) await appsClient.attachItem(chat, object)
  } catch {
    toast(`Could not attach ${list.length > 1 ? 'these' : 'this'} to ${name}`, { toasterId: RENSHI_TOASTER })
  }
}

/** A session with them all in its message. */
export async function startFromNotifications(list: AppNotification[]) {
  if (await notificationsApps().start(objects(list))) void markRead(list.filter((n) => !n.read), true)
}

/** The options an app gave its kind as icons, those they all have. */
export const quickOf = (app: NotificationApp | undefined, list: AppNotification[]): string[] => {
  const quick = list.map((n) => (n.app === app?.app && app.kinds.find((k) => k.id === n.kind)?.quick) || [])
  return quick[0].filter((id) => quick.every((q) => q.includes(id)))
}

/** The app's own options for a notification, or for several of the same app: those they all have. None on an archived one: they act on its service's. */
export const actionsOf = (app: NotificationApp | undefined, list: AppNotification[]): NotificationAction[] =>
  list.some((n) => n.archived) ? [] : (app?.actions ?? []).filter((a) => list.every((n) => n.app === app?.app && (!a.kinds || a.kinds.includes(n.kind))))

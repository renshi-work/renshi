import type { AppItemData } from '../../../shared/core/app-items'

/**
 * What the installed apps report, shown on the
 * Notifications screen. Apps only: a session that finished or needs the user never enters it, its dot in the
 * sidebar says so. The app's server.ts checks its service in the background and hands over the current list
 * (`notifications.sync`, the feature's main/center.ts); Renshi owns everything else.
 */

/** What a notification does: listed on the screen, a banner from the computer, a sound. */
export interface NotificationAlerts {
  list: boolean
  banner: boolean
  sound: boolean
}

/** A kind of notification an app sends ("Mentions"), with what it does until the user decides otherwise. */
export interface NotificationKind extends NotificationAlerts {
  id: string
  label: string
  /** A lucide icon's name, the badge on the app's logo ("at-sign"). */
  icon?: string
  /** What the bar above an open one shows, two at most: `START_SESSION`, `ATTACH_TO_CHAT` or an action's id. */
  quick: string[]
}

export const START_SESSION = 'start-session'
export const ATTACH_TO_CHAT = 'attach-to-chat'

/** Something the app can do with a notification ("Snooze"), in its menu and, if the app wants, in the bar. */
export interface NotificationAction {
  id: string
  label: string
  /** A lucide icon's name. */
  icon?: string
  /** The single key that runs it on the selected notification ("H"). */
  key?: string
  /** Asked in a submenu: until when, to whom. */
  options?: { id: string; label: string }[]
  /** Only for these kinds; all of them when unset. */
  kinds?: string[]
}

/** An app that can notify: what the screen needs to draw and filter its notifications. */
export interface NotificationApp {
  /** The app's id (`vqa/linear`): its installations are not told apart. */
  app: string
  name: string
  kinds: NotificationKind[]
  actions: NotificationAction[]
  /** Deleting one here deletes it in its service too. */
  deletes: boolean
}

export interface AppNotification {
  /** `<installation id>:<the app's own id>`. */
  id: string
  installation: string
  /** The app's id (`vqa/linear`). */
  app: string
  kind: string
  /** What it is about: an issue's title. */
  title: string
  /** Its short id, before the title: ENG-482. */
  key?: string
  /** What happened and who did it: "Maya Okafor mentioned you: can you check…". */
  text: string
  /** The app's page shown on the right (`/issues/ENG-482?comment=…`). */
  page?: string
  /** Its page on the service's own site. */
  url?: string
  /** What Start session and Attach to chat hand over. */
  item?: AppItemData
  at: number
  read: boolean
  /** Archived by the user: out of Inbox, always read, kept by Renshi after its app stops listing it. */
  archived?: true
}

/** Why an installation's list may be out of date: its key is refused, or its check keeps failing. */
export interface NotificationTrouble {
  installation: string
  app: string
  kind: 'refused' | 'unreachable'
  /** The refused key's name (manifest `keys`). */
  key?: string
  /** The last check that worked. */
  checkedAt?: number
  /** Why the last check failed: only an app being built says (its Notifications tab). */
  error?: string
}

export interface NotificationsState {
  /** The latest first. */
  items: AppNotification[]
  apps: NotificationApp[]
  trouble: NotificationTrouble[]
  /** The installations being checked now: only for apps being built (their Refresh spins). */
  checking?: string[]
}

export const NO_NOTIFICATIONS: NotificationsState = { items: [], apps: [], trouble: [] }

/** What the list is narrowed to. Empty lists mean "any". */
export interface NotificationFilter {
  query: string
  unread: boolean
  /** App ids. */
  apps: string[]
  /** `notificationKindKey`s: two apps may both call a kind "comment". */
  kinds: string[]
  /** Archived ones: only them (Archived), or with the others (All). Unset hides them (Inbox, views saved before the archive). */
  archived?: 'only' | 'any'
}

export const NO_FILTER: NotificationFilter = { query: '', unread: false, apps: [], kinds: [] }

/** A filter the user saved: a tab of the Notifications screen. */
export interface NotificationView {
  id: string
  name: string
  filter: NotificationFilter
}

/** What the user set for one app: its general switches, then its kinds'. Unset = quiet (`APP_ALERTS`), or what the kind declares. */
export interface AppAlertSettings extends Partial<NotificationAlerts> {
  kinds?: Record<string, Partial<NotificationAlerts>>
}

export interface NotificationSettings {
  /** By app id. */
  apps: Record<string, AppAlertSettings>
  views: NotificationView[]
}

/** The one sound of every notification, sessions' and apps' (`Settings.notificationSound`, macOS's system sounds). */
export type NotificationSound = 'Glass' | 'Ping' | 'Pop' | 'Hero' | 'Submarine' | 'Funk' | 'Tink'

export const NOTIFICATION_SOUNDS: readonly NotificationSound[] = ['Glass', 'Ping', 'Pop', 'Hero', 'Submarine', 'Funk', 'Tink']

/** The part of Settings the notifications read and change. */
export interface NotificationsSettingsPart {
  notifications: NotificationSettings
  notificationSound: NotificationSound
}

/** The notifications' settings actions (part of `SettingsAction`, applied by `applySettingsAction`; rules in main/settings.ts). */
export type NotificationSettingsAction =
  /** What an app's notifications do: its general switches, or one kind's. */
  | { type: 'notification.alerts'; app: string; kind?: string; patch: Partial<NotificationAlerts> }
  /** Adds or replaces a saved view of the Notifications screen. */
  | { type: 'notification.view.save'; view: NotificationView }
  | { type: 'notification.view.remove'; id: string }

/** An app just installed is listed and makes no noise. */
export const APP_ALERTS: NotificationAlerts = { list: true, banner: false, sound: false }

export const notificationKindKey = (app: string, kind: string) => `${app}#${kind}`

const pick = (own: Partial<NotificationAlerts> | undefined, base: NotificationAlerts): NotificationAlerts => ({
  list: own?.list ?? base.list,
  banner: own?.banner ?? base.banner,
  sound: own?.sound ?? base.sound
})

/** An app's general switches. */
export const appAlerts = (settings: NotificationSettings, app: string) => pick(settings.apps[app], APP_ALERTS)

/** A kind's own switches, whatever its app's say. */
export const kindAlerts = (settings: NotificationSettings, app: string, kind: NotificationKind) => pick(settings.apps[app]?.kinds?.[kind.id], kind)

/** What a notification really does: its kind's switch and its app's are both on; one that is not listed does nothing. */
export function effectiveAlerts(settings: NotificationSettings, app: string, kind: NotificationKind | undefined): NotificationAlerts {
  const general = appAlerts(settings, app)
  const own = kind ? kindAlerts(settings, app, kind) : { list: true, banner: true, sound: true }
  const list = general.list && own.list
  return { list, banner: list && general.banner && own.banner, sound: list && general.sound && own.sound }
}

export function matchesFilter(n: AppNotification, filter: NotificationFilter, appName: string): boolean {
  if (filter.archived === 'only' ? !n.archived : n.archived && filter.archived !== 'any') return false
  if (filter.unread && n.read) return false
  if (filter.apps.length && !filter.apps.includes(n.app)) return false
  if (filter.kinds.length && !filter.kinds.includes(notificationKindKey(n.app, n.kind))) return false
  const words = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const text = `${n.key ?? ''} ${n.title} ${n.text} ${appName}`.toLowerCase()
  return words.every((w) => text.includes(w))
}

/** A filter that narrows nothing. */
export const isOpenFilter = (f: NotificationFilter) => !f.query.trim() && !f.unread && !f.apps.length && !f.kinds.length

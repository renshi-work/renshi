import { defineContract } from '../../../shared/ipc-contract'
import type { NotificationsState } from './notifications'

export type * from './notifications'
export {
  APP_ALERTS,
  ATTACH_TO_CHAT,
  NOTIFICATION_SOUNDS,
  NO_FILTER,
  NO_NOTIFICATIONS,
  START_SESSION,
  appAlerts,
  effectiveAlerts,
  isOpenFilter,
  kindAlerts,
  matchesFilter,
  notificationKindKey
} from './notifications'

/** What the Notifications screen, its sidebar row and Settings ask of main: `window.api.notifications`. */
export interface NotificationsCalls {
  /** The list (latest first), the apps that notify and what is wrong with their checks. */
  state(): Promise<NotificationsState>
  /** The notification whose banner opened the window (macOS, the window closed), once. */
  toOpen(): Promise<string | null>
  /** Read or unread, here at once and then in their service. Resolves with how many their service refused (back in the list). */
  mark(ids: string[], read: boolean): Promise<number>
  /**
   * Archives them (read, here and then in their service, as `mark` does) or unarchives them (back in Inbox, read,
   * no service told). Resolves with how many their service refused (back as they were).
   */
  archive(ids: string[], archived: boolean): Promise<number>
  /** Deletes them here and in their service when the app can. Resolves with how many were refused. */
  delete(ids: string[]): Promise<number>
  /** One of the app's own actions ("Snooze"), with the option picked in its submenu. Resolves with how many were refused. */
  runAction(ids: string[], action: string, option?: string): Promise<number>
  /** "Try again": checks an installation now (or an app being built: its holder id). */
  check(installation: string): Promise<void>
  /**
   * What the apps being built report, for their Notifications tab: their holder id stands for the installation (the
   * notifications' `installation` and `app`). Kept in memory, never on the screen or in its count. `mark`, `delete`,
   * `runAction` and `check` take theirs too.
   */
  previewState(): Promise<NotificationsState>
  /** Show as banner: the computer's banner for one now (Renshi in front too), with its sound when its kind's is on. False when the computer has none. */
  showBanner(id: string): Promise<boolean>
}

export interface NotificationsEvents {
  /** The list, the apps or their trouble changed. */
  changed: { state: NotificationsState }
  /** The same for the apps being built (`previewState`). */
  previewChanged: { state: NotificationsState }
  /** A banner of an app being built was clicked: its Notifications tab opens on it. */
  previewOpened: { id: string }
}

export const notificationsContract = defineContract<NotificationsCalls, NotificationsEvents>('notifications', {
  calls: {
    state: 'invoke',
    toOpen: 'invoke',
    mark: 'invoke',
    archive: 'invoke',
    delete: 'invoke',
    runAction: 'invoke',
    check: 'invoke',
    previewState: 'invoke',
    showBanner: 'invoke'
  },
  events: { changed: true, previewChanged: true, previewOpened: true }
})

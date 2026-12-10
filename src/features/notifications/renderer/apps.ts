import type { ComponentType } from 'react'

/** A key an app asks for (`AppKeyDef`, the apps' type: named here through the call that lists the apps). */
export type AppKeyDef = NonNullable<Awaited<ReturnType<Window['api']['apps']['list']>>[number]['manifest']['keys']>[number]

/** An app's item as it crosses to a chat (`AppObject`, the apps' type: named here through the call that takes it). */
export type AppObject = Parameters<Window['api']['apps']['attachItem']>[1]

/**
 * What the Notifications screen shows and does of the apps. Their renderer side gives it (features/apps
 * `notificationsApps`), through core at startup (`configureNotificationsApps`, renderer main.tsx): the apps import
 * this feature, never the other way round.
 */
export interface NotificationsAppsHost {
  /** An app's logo. */
  AppLogo: ComponentType<{ icon?: string; name: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string }>
  /** Every app's logo, by app id (a hook). */
  useAppIcons: () => Record<string, string | undefined>
  /**
   * An installation's page, on the right of the screen: no Renshi row, `useEmbedded()` true in it; a link to another page
   * opens the app full window with "Back to Notifications".
   */
  AppPage: ComponentType<{ installation: string; version: number; path: string }>
  /** Change key, beside a refused key's line. */
  ChangeKeyDialog: ComponentType<{ app: string; installation: string; defs: AppKeyDef[]; open: boolean; onOpenChange: (open: boolean) => void }>
  /** A key that used to work and is refused now: "Linear no longer accepts this key" (`keys`: all the app's). */
  refusedKeyLine: (key: AppKeyDef, keys: AppKeyDef[]) => string
  /** The installation full window at a page, with "Back to Notifications". */
  open: (installation: string, path?: string) => void
  /** A session with these items in its first message, in the project the user picks: its id, undefined when dismissed. */
  start: (objects: AppObject[]) => Promise<string | undefined>
  /** Where a notification's item comes from: its installation, or (a holder id) the app being built. */
  sourceOf: (installation: string) => AppObject['source']
}

let host: NotificationsAppsHost | null = null

/** Given once by core, before the first render. */
export function configureNotificationsApps(apps: NotificationsAppsHost) {
  host = apps
}

/** The apps' parts (see `NotificationsAppsHost`). */
export function notificationsApps(): NotificationsAppsHost {
  if (!host) throw new Error('The Notifications screen needs the apps: call configureNotificationsApps first.')
  return host
}

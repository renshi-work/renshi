import type { SentNotification } from '@renshi/app-sdk'
import { APP_ALERTS, type NotificationAction, type NotificationApp, type NotificationKind } from '../shared'

/**
 * What an app's server.ts may export to report things while no page of it is open, read here from the
 * loaded module with everything optional and checked (the agent writes it):
 *
 *   export const background = { every: '1m', run: check }       // Renshi calls it while it is open
 *   export const notificationKinds = { mention: { label, icon, banner, sound, list, quick } }
 *   export const notificationQuick = ['start-session']          // the bar's icons, for kinds that do not say
 *   export const onNotification = { read: (n, read) => …, delete: (n) => … }
 *   export const notificationActions = [{ id, label, icon, key, options, kinds, run: (n, option) => …, then: 'gone' }]
 */

/** A notification as server.ts hands it over, and gets it back in `onNotification` and the actions (@renshi/app-sdk). */
export type { SentNotification }

type Handler = (n: SentNotification, value?: unknown) => unknown

export interface AppBackground {
  /** Milliseconds between two checks; absent = the app has no background check. */
  every?: number
  run?: () => unknown
  app: NotificationApp
  read?: Handler
  delete?: Handler
  actions: Map<string, { run: Handler; gone: boolean }>
}

const MINUTE = 60_000

/** "5m", "1h" (a minute at the fastest, a minute when it cannot be read). */
function interval(every: unknown): number {
  const [, n, unit] = /^(\d+)\s*(s|m|h)$/.exec(String(every ?? '1m').trim()) ?? []
  const ms = Number(n) * ({ s: 1000, m: MINUTE, h: 60 * MINUTE }[unit] ?? 0)
  return Math.max(MINUTE, ms || MINUTE)
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {})
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const fn = (value: unknown) => (typeof value === 'function' ? (value as Handler) : undefined)
const texts = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined)
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)

/** Whether a server.ts module has anything to do with notifications. */
export const reportsNotifications = (exports: Record<string, unknown>) => !!exports.background || !!exports.notificationKinds

export function appBackground(appId: string, name: string, exports: Record<string, unknown>): AppBackground {
  const background = record(exports.background)
  const handlers = record(exports.onNotification)
  const quick = texts(exports.notificationQuick) ?? []
  const kinds = Object.entries(record(exports.notificationKinds)).map(([id, value]): NotificationKind => {
    const kind = record(value)
    return {
      id,
      label: text(kind.label) ?? id,
      ...(text(kind.icon) && { icon: text(kind.icon) }),
      quick: (texts(kind.quick) ?? quick).slice(0, 2),
      // Once the user turns the app's banners or sounds on, a kind follows unless it says otherwise.
      list: flag(kind.list, APP_ALERTS.list),
      banner: flag(kind.banner, true),
      sound: flag(kind.sound, true)
    }
  })
  const actions: NotificationAction[] = []
  const runs: AppBackground['actions'] = new Map()
  for (const value of Array.isArray(exports.notificationActions) ? exports.notificationActions : []) {
    const action = record(value)
    const id = text(action.id)
    const run = fn(action.run)
    if (!id || !run) continue
    const options = (Array.isArray(action.options) ? action.options : []).map(record).flatMap((o) => (text(o.id) ? [{ id: text(o.id)!, label: text(o.label) ?? text(o.id)! }] : []))
    actions.push({
      id,
      label: text(action.label) ?? id,
      ...(text(action.icon) && { icon: text(action.icon) }),
      ...(text(action.key)?.length === 1 && { key: text(action.key)!.toUpperCase() }),
      ...(options.length && { options }),
      ...(texts(action.kinds) && { kinds: texts(action.kinds) })
    })
    runs.set(id, { run, gone: action.then === 'gone' })
  }
  return {
    ...(fn(background.run) && { every: interval(background.every), run: background.run as () => unknown }),
    app: { app: appId, name, kinds, actions, deletes: !!fn(handlers.delete) },
    read: fn(handlers.read),
    delete: fn(handlers.delete),
    actions: runs
  }
}

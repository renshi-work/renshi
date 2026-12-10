import type { NotificationAlerts, NotificationSettings, NotificationsSettingsPart as Settings, NotificationView } from '../shared'

/** What the apps' notifications do, and the views saved on the Notifications screen (the `notification.*` settings actions, dispatched by `applySettingsAction`; shared/notifications.ts). */

const save = (settings: Settings, change: Partial<NotificationSettings>): Partial<Settings> => ({ notifications: { ...settings.notifications, ...change } })

/** An app's general switches, or (`kind`) one of its kinds'. */
export function notificationAlerts(settings: Settings, app: string, kind: string | undefined, patch: Partial<NotificationAlerts>): Partial<Settings> {
  const { apps } = settings.notifications
  const before = apps[app] ?? {}
  const next = kind ? { ...before, kinds: { ...before.kinds, [kind]: { ...before.kinds?.[kind], ...patch } } } : { ...before, ...patch }
  return save(settings, { apps: { ...apps, [app]: next } })
}

export function saveNotificationView(settings: Settings, view: NotificationView): Partial<Settings> {
  const clean = { ...view, name: view.name.trim() }
  if (!clean.name) throw new Error('Give the view a name.')
  const { views } = settings.notifications
  return save(settings, { views: views.some((v) => v.id === clean.id) ? views.map((v) => (v.id === clean.id ? clean : v)) : [...views, clean] })
}

export const removeNotificationView = (settings: Settings, id: string) => save(settings, { views: settings.notifications.views.filter((v) => v.id !== id) })

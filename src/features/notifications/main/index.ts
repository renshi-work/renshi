/** The Notifications feature in main: what the rest of main may use (see ../CLAUDE.md). */
export {
  createNotificationCenter,
  type NotificationCenter,
  type NotificationCenterHost,
  type NotificationSource,
  type NotificationSourcesHost,
  type ServerNotifications
} from './center'
export type { SentNotification } from './background'
export { electronNotifications } from './electron'
export { notificationsHandlers } from './handlers'
export { notificationAlerts, removeNotificationView, saveNotificationView } from './settings'

import { BellIcon } from 'lucide-react'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { NotificationsSettings } from './NotificationsSettings'

/** Settings → Notifications: banners and sounds for sessions, what each app's notifications do, the one sound. */
export const notificationsSettingsPage: SettingsPageEntry<'notifications'> = {
  id: 'notifications',
  label: 'Notifications',
  icon: BellIcon,
  group: 'Personal',
  Page: NotificationsSettings
}

/** Settings → Notifications' searchable rows. */
export const notificationsSettingRows: SettingEntry[] = [
  { id: 'notify-finish', page: 'notifications', label: 'A session finishes', keywords: 'notifications notify banner sound alert done' },
  { id: 'notify-approval', page: 'notifications', label: 'A session needs you', keywords: 'notifications notify banner sound approval permission question' },
  { id: 'notify-apps', page: 'notifications', label: 'App notifications', keywords: 'notify banner sound list mentions comments kinds' },
  { id: 'notification-sound', page: 'notifications', label: 'Notification sound', keywords: 'audio chime completion' }
]

import { Notification, powerMonitor } from 'electron'
import type { NotificationCenterHost } from './center'

/** The computer's side of the notification center: its banners and its waking up (the rest is plain Node, tested). */
export const electronNotifications: Pick<NotificationCenterHost, 'banner' | 'onResume'> = {
  banner(title, body, onClick) {
    if (!Notification.isSupported()) return false
    const banner = new Notification({ title, body, silent: true })
    banner.on('click', onClick)
    banner.show()
    return true
  },
  onResume: (listener) => void powerMonitor.on('resume', listener)
}

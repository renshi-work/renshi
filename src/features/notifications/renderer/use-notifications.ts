import { useMemo } from 'react'
import { NO_NOTIFICATIONS, type NotificationsState } from '../shared'
import { createStore, useStore } from '@/lib/store'
import { notificationsClient } from './client'
import { ignore } from '@/lib/report'

// What the installed apps report (main keeps the list: ../main/center.ts), for the screen, its sidebar row and Settings:
// asked of main on first use and kept live by its `changed` events (an event that came first wins over the answer).
const store = createStore<NotificationsState>(NO_NOTIFICATIONS, (store) => {
  let heard = false
  notificationsClient.on('changed', ({ state }) => {
    heard = true
    store.set(state)
  })
  void notificationsClient.state().then((state) => heard || store.set(state)).catch(ignore)
})

export const notifications = (): NotificationsState => store.get()
export const useNotifications = (): NotificationsState => useStore(store, (s) => s)

// What the apps being built report (main's previews' center), for their Notifications and Alerts tabs: the same way.
const previews = createStore<NotificationsState>(NO_NOTIFICATIONS, (store) => {
  let heard = false
  notificationsClient.on('previewChanged', ({ state }) => {
    heard = true
    store.set(state)
  })
  void notificationsClient.previewState().then((state) => heard || store.set(state)).catch(ignore)
})

export const previewNotifications = (): NotificationsState => previews.get()

/** One app being built's (its holder id): its notifications, its app (kinds, actions) once read, its trouble, whether it is being checked. */
export function usePreviewNotifications(holderId: string) {
  const all = useStore(previews, (s) => s)
  return useMemo(
    () => ({
      items: all.items.filter((n) => n.installation === holderId),
      app: all.apps.find((a) => a.app === holderId),
      trouble: all.trouble.find((t) => t.installation === holderId),
      checking: !!all.checking?.includes(holderId)
    }),
    [all, holderId]
  )
}

import { useEffect, useRef } from 'react'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { markArrived } from '@/chat/composer/arrivals'
import { createStore, useStore } from '@/lib/store'
import { browsersClient, capturesClient } from './client'
import { clipNoticeCleared, clipNoticesAfter, type ClipNotice, type ClipNotices } from './clip-notice'

/*
 * Clips main made from a page's menu (or ⌃⇧Q): their pill is ringed as it lands in the message box (core's
 * `arrivals.ts`), wherever that box is; a picture that could not be read gives that browser's row (`clip-notice.ts`).
 * Listened from the first browser panel on, for the launch.
 */
const notices = createStore<ClipNotices>({}, (store) => {
  // A closed browser (its state gone) takes its row with it.
  browsersClient.on('state', ({ browserId, state }) => {
    if (!state) store.set((s) => clipNoticeCleared(s, browserId))
  })
  capturesClient.on('clipFailed', ({ browserId }) => store.set((s) => clipNoticesAfter(s, { type: 'failed', browserId })))
  capturesClient.on('clipAdded', ({ browserId, clipId, unread }) => {
    markArrived(clipId)
    store.set((s) => clipNoticesAfter(s, { type: 'added', browserId, unread }))
  })
})

/** The row under this browser's toolbar about a picture a clip could not read, if any. */
export const useClipNotice = (browserId: BrowserId): ClipNotice | undefined => useStore(notices, (s) => s[browserId])

/** Dismiss, or a screenshot taken in that browser, ends its row. */
export const clearClipNotice = (browserId: BrowserId): void => notices.set((s) => clipNoticeCleared(s, browserId))

/**
 * Hears this browser's new clips: `onAdded` gets the chat it was attached to (null: none yet, a new chat's) and its
 * id, for the panel to show that chat with the caret in its message box.
 */
export function useClipArrivals(browserId: BrowserId, onAdded: (chatId: ChatId | null, clipId: string) => void): void {
  const handler = useRef(onAdded)
  useEffect(() => {
    handler.current = onAdded
  })
  useEffect(
    () =>
      capturesClient.on('clipAdded', (e) => {
        if (e.browserId === browserId) handler.current(e.chatId, e.clipId)
      }),
    [browserId]
  )
}

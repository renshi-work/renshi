import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Recording } from '../../captures/shared'
import { createStore, useStore } from '@/lib/store'

/*
 * What each browser says after Stop (captures' `RecordingSavedRow`): the recording saved, kept by browser for the launch
 * so the row is back when the browser shows again while the recording still waits in a message box.
 */

export interface RecordingNotice {
  recording: Recording
  /** It was seen waiting in a chat's message box: once it is in none (sent, taken off), the notice ends. */
  waited: boolean
}

const notices = createStore<Partial<Record<BrowserId, RecordingNotice>>>({})

export function noteRecording(browserId: BrowserId, recording: Recording): void {
  notices.set((s) => ({ ...s, [browserId]: { recording, waited: false } }))
}

export function clearRecordingNotice(browserId: BrowserId): void {
  notices.set((s) => {
    if (!s[browserId]) return s
    const next = { ...s }
    delete next[browserId]
    return next
  })
}

/**
 * Where the notice's recording is now (`noticeChat`, or null): first seen waiting, the notice remembers it; then in no
 * message box, it ends. Before it is first seen (the attachment may reach the store after Stop) it stays.
 */
export function settleRecordingNotice(browserId: BrowserId, waitingIn: ChatId | null): void {
  const notice = notices.get()[browserId]
  if (!notice) return
  if (waitingIn && !notice.waited) notices.set((s) => ({ ...s, [browserId]: { ...notice, waited: true } }))
  else if (!waitingIn && notice.waited) clearRecordingNotice(browserId)
}

export const readRecordingNotice = (browserId: BrowserId): RecordingNotice | undefined => notices.get()[browserId]

export const useRecordingNotice = (browserId: BrowserId): RecordingNotice | undefined => useStore(notices, (s) => s[browserId])

/** The chat whose next message holds this attachable (a recording waiting to be sent), or null. */
export function noticeChat(id: string, chats: readonly { id: ChatId; attached: readonly string[] }[]): ChatId | null {
  return chats.find((c) => c.attached.includes(id))?.id ?? null
}

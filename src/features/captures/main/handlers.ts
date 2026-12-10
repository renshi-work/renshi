import type { Handlers } from '../../../shared/ipc-contract'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { CapturesCalls } from '../shared'
import type { SessionCaptures } from './session-captures'

/** Where a capture went, for telemetry: the chat on screen, another chat, or none yet (a new chat). */
export type CaptureTarget = 'on_screen' | 'other' | 'new'

/** What the IPC handlers need from the app. */
export interface CapturesHandlersDeps {
  /** The captures of the session the browser belongs to, undefined once the browser is closed. */
  browserCaptures(browserId: BrowserId): SessionCaptures | undefined
  /** The captures of the session an open chat is in (throws when the chat is closed or gone). */
  chatCaptures(chatId: ChatId): SessionCaptures
  /** Gives the app window the keyboard (a screenshot's Esc and Enter must reach the frozen page, not the browser's). */
  focusWindow(): void
  captureTarget(chatId: ChatId | null): CaptureTarget
  track(event: 'capture_added', properties: Record<string, string | number | boolean>): void
}

/** Main's side of `window.api.captures`. */
export function capturesHandlers(deps: CapturesHandlersDeps): Handlers<CapturesCalls> {
  const captures = (browserId: BrowserId) => {
    const found = deps.browserCaptures(browserId)
    if (!found) throw new Error('That browser is closed.')
    return found
  }
  return {
    pick: async (browserId, point) => captures(browserId).pickElement(browserId, point),
    async cancelPick(browserId) {
      deps.browserCaptures(browserId)?.cancelPick(browserId)
    },
    async saveComment(browserId, chatId, feedback) {
      const comment = captures(browserId).saveAnnotation(browserId, chatId, feedback)
      deps.track('capture_added', { kind: 'comment', target: deps.captureTarget(chatId) })
      return comment
    },
    async startScreenshot(browserId) {
      // The shortcut can come while the page has the keyboard.
      deps.focusWindow()
      return captures(browserId).startScreenshot(browserId)
    },
    fullPage: async (browserId) => captures(browserId).fullPageScreenshot(browserId),
    async saveScreenshot(browserId, chatId, shot) {
      const screenshot = captures(browserId).saveScreenshot(browserId, chatId, shot)
      deps.track('capture_added', { kind: 'screenshot', scope: shot.scope, marks: shot.edit.marks.length, target: deps.captureTarget(chatId) })
      return screenshot
    },
    async cancelScreenshot(browserId) {
      deps.browserCaptures(browserId)?.cancelScreenshot(browserId)
    },
    async updateScreenshot(chatId, artifactId, shot) {
      return deps.chatCaptures(chatId).updateScreenshot(chatId, artifactId, shot)
    },
    async importScreenshot(chatId, png, name) {
      return deps.chatCaptures(chatId).importScreenshot(chatId, png, name)
    },
    startRecording: async (browserId, chatId) => deps.chatCaptures(chatId).startRecording(browserId, chatId),
    recordingChunk: (browserId, bytes) => captures(browserId).recordingChunk(browserId, bytes),
    async stopRecording(browserId, video, target) {
      const recording = await captures(browserId).stopRecording(browserId, video, target)
      // Where it went: none yet for a new chat, else the chat it was attached to (by default the one it was started for).
      const to = target === null ? null : (recording?.capturedIn ?? target)
      deps.track('capture_added', { kind: 'recording', video: !!video, target: to === undefined ? 'on_screen' : deps.captureTarget(to) })
      return recording
    }
  }
}

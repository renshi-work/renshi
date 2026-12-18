import { defineContract } from '../../../shared/ipc-contract'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Annotation, ElementPick, FullPageCapture, Recording, RecordingPointer, Screenshot, ScreenshotFrame, ScreenshotSave } from './types'

export type * from './types'
export { annotationSharedKind, captureTitle, clipSharedKind, clipTitle, isCapture, isClip, isRecording, recordingSharedKind, screenshotSharedKind } from './kind'
export { clipBrowserFate, type ClipBrowserFate, type ClipFateBrowser, type ClipFateChat } from './clip-fate'

/**
 * A recording's video at stop: `ext` (mp4 or webm) of the chunks the renderer streamed with `recordingChunk`, or, from
 * an installed app (`recordStop`), the whole file in `data`. Null when the encoder is gone: the chunks on disk are kept.
 */
export type RecordingVideo = { data?: Uint8Array; ext: string } | null

/**
 * What the renderer asks of main about captures: `window.api.captures`. `chatId` null when saving: for a new chat
 * ("New chat" in the chat menu), kept in Captures and attached nowhere until the new chat adopts it.
 */
export interface CapturesCalls {
  /** Lets the user pick an element of the browser's page (or takes the one at `point` of the view); null when cancelled. */
  pick(browserId: BrowserId, point?: { x: number; y: number }): Promise<ElementPick | null>
  cancelPick(browserId: BrowserId): Promise<void>
  /** The last pick becomes an element comment, attached to the chat's next message. */
  saveComment(browserId: BrowserId, chatId: ChatId | null, feedback: string): Promise<Annotation>
  /** Freezes the browser's page for a screenshot: what it shows now, with its page. */
  startScreenshot(browserId: BrowserId): Promise<ScreenshotFrame>
  /** The whole page of the browser being screenshotted. */
  fullPage(browserId: BrowserId): Promise<FullPageCapture>
  /** Keeps the screenshot the user cropped and marked up, attached to the chat's next message. */
  saveScreenshot(browserId: BrowserId, chatId: ChatId | null, shot: ScreenshotSave): Promise<Screenshot>
  cancelScreenshot(browserId: BrowserId): Promise<void>
  /** A screenshot reopened from Captures: saved over itself, or as a new one when a sent message carries it. */
  updateScreenshot(chatId: ChatId, artifactId: string, shot: ScreenshotSave): Promise<Screenshot>
  /** An image as a screenshot without a page, attached to the chat's next message (no longer used by the composer). */
  importScreenshot(chatId: ChatId, png: Uint8Array, name?: string): Promise<Screenshot>
  /** Starts recording the browser for `chatId` (the chat on screen); frames arrive as `frame` events. */
  startRecording(browserId: BrowserId, chatId: ChatId): Promise<void>
  /** The next piece of the recording's video (the encoder's 1 s chunks), appended on disk; sent one after the other. */
  recordingChunk(browserId: BrowserId, bytes: Uint8Array): Promise<void>
  /**
   * Stops the recording; it goes to `target`'s next message (null: none yet, for a new chat; undefined: the chat it
   * was started for). Undefined when the browser was not recording.
   */
  stopRecording(browserId: BrowserId, video: RecordingVideo, target?: ChatId | null): Promise<Recording | undefined>
}

export interface CapturesEvents {
  /** A screencast frame of a recording in progress, for the renderer's video encoder. */
  frame: { browserId: BrowserId; jpeg: Uint8Array }
  /** The mouse pointer moved over (or left) a recording's page: the encoder draws it on the video. */
  pointer: { browserId: BrowserId; at: RecordingPointer }
  /**
   * Main made a clip from the page's menu (or ⌃⇧Q) and attached it to `chatId`'s next message (null: a new chat's): the
   * composer rings its pill. `unread`: pictures that could not be read; the row under the browser's toolbar then offers
   * a screenshot instead.
   */
  clipAdded: { browserId: BrowserId; chatId: ChatId | null; clipId: string; unread: number }
  /**
   * "Add Image to Chat" (or a selection whose only pictures could not be read) made no clip: the picture could not be
   * read (a signed address that expired, a picture drawn by script). The row under the browser's toolbar says so and
   * offers a screenshot instead.
   */
  clipFailed: { browserId: BrowserId; reason: 'picture' }
}

export const capturesContract = defineContract<CapturesCalls, CapturesEvents>('captures', {
  calls: {
    pick: 'invoke',
    cancelPick: 'invoke',
    saveComment: 'invoke',
    startScreenshot: 'invoke',
    fullPage: 'invoke',
    saveScreenshot: 'invoke',
    cancelScreenshot: 'invoke',
    updateScreenshot: 'invoke',
    importScreenshot: 'invoke',
    startRecording: 'invoke',
    recordingChunk: 'invoke',
    stopRecording: 'invoke'
  },
  events: { frame: true, pointer: true, clipAdded: true, clipFailed: true }
})

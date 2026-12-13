import type { ChatId } from '../../../shared/core/ids'
import type { FeedbackEntry, FeedbackKind } from '../../../shared/core/feedback'
import type { ScreenshotMark } from '../../captures/shared'

export type { FeedbackEntry, FeedbackKind }

/** An error the app logged lately (main's app log, paths redacted). */
export interface RecentError {
  at: number
  /** `main`, `renderer` or `agent`. */
  source: string
  message: string
  /** The crash report it was also sent as. */
  eventId?: string
}

/** The facts about the computer and the app. */
export interface FeedbackSystem {
  app: string
  os: string
  arch: string
  locale: string
}

/**
 * What the dialog shows besides the user's own words, read when it opens: the system and the agents (always sent, as
 * Sentry's contexts and the `agent.*` tags), the errors and the log ("Logs").
 */
export interface FeedbackDiagnostics {
  system: FeedbackSystem
  /** The installed agents only, by name and version: never an account or a path. */
  agents: Array<{ name: string; version?: string }>
  errors: RecentError[]
  /** The app log's last lines. */
  log: string[]
}

/**
 * The OS's leave to record the screen (macOS's Screen Recording): `relaunch` when it was given after Renshi launched,
 * so it works only once Renshi reopens.
 */
export type RecordingAccess = 'granted' | 'denied' | 'relaunch'

/**
 * The rows of "Include", each on or off: only what is both optional and the user's (the system and the agents are always
 * sent, like what Sentry adds by itself; the error a report is about goes with it).
 */
export interface FeedbackRows {
  screenshot: boolean
  recording: boolean
  /** "Logs": the recent errors and the app log. */
  activity: boolean
  chat: boolean
}

/** A screenshot's last edit (its area and marks), to edit it again. */
export interface ShotEdit {
  crop: { x: number; y: number; w: number; h: number }
  marks: ScreenshotMark[]
  cssPerPx: number
}

/**
 * A draft kept in main across a restart (macOS's Screen Recording leave works only after one): what the user wrote
 * and chose, and the screenshots. Never the recording (there is none without the leave).
 */
export interface KeptDraft {
  entry: FeedbackEntry
  /** Absent in a draft an earlier version kept: the entry's kind then. */
  kind?: FeedbackKind
  error?: string
  message: string
  email: string | null
  shots: { png: Uint8Array; original: string; edit?: ShotEdit }[]
  rows: FeedbackRows
  turns: number | 'all'
}

/** A recording of the window: Renshi's window only, never the rest of the screen; no sound. */
export interface FeedbackRecording {
  data: Uint8Array
  type: 'video/mp4' | 'video/webm'
}

/** What the user sends. */
export interface FeedbackReport {
  entry: FeedbackEntry
  /** A bug or an idea, as the user chose (the `kind` tag). */
  kind: FeedbackKind
  message: string
  email?: string
  /** Flattened PNGs (marks and blur baked in), none when the Screenshot row is off. Never an editor's source picture. */
  screenshots: Uint8Array[]
  /** The window as it moved (`recording.mp4`, `.webm` where MP4 cannot be made), when the Recording row is on. */
  recording?: FeedbackRecording
  /** "Logs": the recent errors and the app log (`errors.txt`, `log.txt`). */
  activity: boolean
  /** The conversation's last `turns` turns (or all), when the row is on. */
  chat?: { chatId: ChatId; turns: number | 'all' }
  /** The error it was opened from ("Report this…"): always sent with it. */
  error?: string
}

export interface SendResult {
  /** The first 8 characters of the event id, for the user to quote. */
  ref: string
  /** Not sent yet (offline): Sentry's store sends it later. */
  queued: boolean
}

/** A native view's picture over the window's (a browser tab, its DevTools), placed in window points. */
export interface CaptureLayer {
  png: Uint8Array
  x: number
  y: number
  width: number
  height: number
}

/** The app window as the user sees it: the page, then each native view on top; the renderer composites them. */
export interface WindowCapture {
  base: Uint8Array
  /** The window's content size in points: the base picture's pixels per point is its width over this. */
  width: number
  height: number
  layers: CaptureLayer[]
}

/** "Conversation" as the dialog shows it: `chat.md`, the tool calls its trace adds (`traceText`), how many turns the chat has. */
export interface ChatTurnsText {
  text: string
  /** What each tool call received and returned, as the trace sends it; empty without a call. */
  trace: string
  total: number
}

/** One span of a feedback's conversation: times in seconds since the epoch; `error` sets an error status with that message. */
export interface FeedbackSpan {
  name: string
  op: string
  start: number
  end: number
  attributes: Record<string, string | number | boolean>
  error?: string
  children: FeedbackSpan[]
}

/** The spans of one report, every one under the same conversation id (Sentry groups by it). */
export interface FeedbackTrace {
  conversationId: string
  spans: FeedbackSpan[]
}

/** One file sent with the feedback. */
export interface FeedbackAttachment {
  filename: string
  data: string | Uint8Array
  contentType: string
}

/** What Sentry receives (main's `feedbackHandlers` builds it, core's `sendFeedback` in main/telemetry sends it). */
export interface FeedbackSend {
  message: string
  email?: string
  /** Where it was sent from (`FeedbackEntry`): Sentry's `source` and the `entry` tag. */
  source: string
  /** The kind and the installed agents (`agentTags`): always sent, like the system Sentry adds by itself. */
  tags: Record<string, string>
  attachments: FeedbackAttachment[]
  /** "Conversation" as spans in the feedback's own trace (beside `chat.md`), when that row is on. */
  trace?: FeedbackTrace
}

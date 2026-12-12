import type { ChatId } from '../../../shared/core/ids'
import type { FeedbackEntry } from '../../../shared/core/feedback'

export type { FeedbackEntry }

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

/** What "What we'll send" lists besides the user's own words, read when the dialog opens. */
export interface FeedbackDiagnostics {
  system: FeedbackSystem
  /** The installed agents only, by name and version: never an account or a path. */
  agents: Array<{ name: string; version?: string }>
  errors: RecentError[]
  /** The app log's last lines. */
  log: string[]
}

/** The rows of "What we'll send" that are on or off by themselves (the screenshots, the chat and the error carry their own). */
export interface FeedbackIncluded {
  system: boolean
  agents: boolean
  errors: boolean
  log: boolean
}

/** What the user sends. */
export interface FeedbackReport {
  entry: FeedbackEntry
  message: string
  email?: string
  /** Flattened PNGs (marks and blur baked in), none when the Screenshot row is off. Never an editor's source picture. */
  screenshots: Uint8Array[]
  include: FeedbackIncluded
  /** This chat's last `turns` turns (or all), when the row is on. */
  chat?: { chatId: ChatId; turns: number | 'all' }
  /** The error it was opened from, when that row is on. */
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

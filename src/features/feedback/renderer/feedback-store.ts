import type { ScreenshotMark } from '../../captures/shared'
import type { ChatId } from '../../../shared/core/ids'
import type { FeedbackEntry, FeedbackReport } from '../shared'
import { createStore, useStore } from '@/lib/store'

/** A screenshot of the draft: the picture sent (`png`, marks and blur baked in) and what re-editing starts from. */
export interface Shot {
  id: string
  png: Uint8Array
  /** `png` as a data URL, for the thumbnails and Preview. */
  url: string
  /** The picture as captured (a data URL): the editor opens on it again, it is never sent. */
  original: string
  /** The area and marks of the last edit, to edit again. */
  edit?: { crop: { x: number; y: number; w: number; h: number }; marks: ScreenshotMark[]; cssPerPx: number }
}

/** The rows of "What we'll send", each on or off. */
export interface FeedbackRows {
  screenshot: boolean
  system: boolean
  agents: boolean
  errors: boolean
  log: boolean
  chat: boolean
  error: boolean
}

export interface FeedbackDraft {
  /** A new one per opening (the diagnostics are read again for it). */
  id: number
  entry: FeedbackEntry
  /** The error it was opened from ("Report this…"). */
  error?: string
  message: string
  /** Null until the user types: the dialog shows the saved address. */
  email: string | null
  shots: Shot[]
  rows: FeedbackRows
  /** How many of the chat's last turns "This chat" sends. */
  turns: number | 'all'
}

/**
 * Where Send feedback is: `capturing` (the window being captured, nothing of ours on screen), `form` / `preview` (the
 * dialog), `taking` (the dialog stepped aside, the capture bar up: Take another), `editing` (a screenshot in the editor).
 */
export type FeedbackPhase = 'closed' | 'capturing' | 'form' | 'preview' | 'taking' | 'editing'

export interface FeedbackState {
  phase: FeedbackPhase
  draft: FeedbackDraft | null
  /** The shot in the editor. */
  editing: string | null
}

export const feedbackStore = createStore<FeedbackState>({ phase: 'closed', draft: null, editing: null })

export const useFeedback = <T>(select: (state: FeedbackState) => T): T => useStore(feedbackStore, select)

let nextDraft = 1

/** A fresh draft: every row on but "This chat" (an opt-in: it holds the user's messages); the error row when there is one. */
export function newDraft(entry: FeedbackEntry, error?: string): FeedbackDraft {
  return {
    id: nextDraft++,
    entry,
    error,
    message: '',
    email: null,
    shots: [],
    rows: { screenshot: true, system: true, agents: true, errors: true, log: true, chat: false, error: !!error },
    turns: 1
  }
}

/** Changes the open draft. */
export function updateDraft(change: (draft: FeedbackDraft) => FeedbackDraft) {
  feedbackStore.set((s) => (s.draft ? { ...s, draft: change(s.draft) } : s))
}

export const setPhase = (phase: FeedbackPhase, editing: string | null = null) => feedbackStore.set((s) => ({ ...s, phase, editing }))

/** A draft can be sent with words, or with no words when it is about an error that goes with it. */
export const canSend = (draft: FeedbackDraft) => !!draft.message.trim() || (!!draft.error && draft.rows.error)

/**
 * What goes to main: only the rows that are on, and of each screenshot only its flattened picture (never `original`
 * or the marks). "This chat" only with a chat on screen.
 */
export function reportOf(draft: FeedbackDraft, email: string, chatId: ChatId | null): FeedbackReport {
  const { rows } = draft
  return {
    entry: draft.entry,
    message: draft.message.trim(),
    ...(email.trim() ? { email: email.trim() } : {}),
    screenshots: rows.screenshot ? draft.shots.map((s) => s.png) : [],
    include: { system: rows.system, agents: rows.agents, errors: rows.errors, log: rows.log },
    ...(rows.chat && chatId ? { chat: { chatId, turns: draft.turns } } : {}),
    ...(rows.error && draft.error ? { error: draft.error } : {})
  }
}

import type { ChatId } from '../../../shared/core/ids'
import type { FeedbackEntry } from '../../../shared/core/feedback'
import type { ChatShare, FeedbackReport, KeptDraft, RecordingAccess, ShotEdit } from '../shared'
import { createStore, useStore } from '@/lib/store'
import type { Clip } from './recording'

/** A screenshot of the draft: the picture sent (`png`, marks and blur baked in) and what re-editing starts from. */
export interface Shot {
  id: string
  png: Uint8Array
  /** `png` as a data URL, for the thumbnails and Preview. */
  url: string
  /** The picture as captured (a data URL): the editor opens on it again, it is never sent. */
  original: string
  /** The area and marks of the last edit, to edit again. */
  edit?: ShotEdit
}

/**
 * A Start recording that did not record: macOS's leave missing (`denied`) or given since launch so Renshi must
 * restart (`relaunch`), shown as steps; or what failed, shown as is.
 */
export type RecordProblem = { access: Exclude<RecordingAccess, 'granted'> } | { failed: string }

/** The leave is missing: the steps say to turn it on. */
export const leaveMissing = (problem: RecordProblem | null): boolean => !!problem && 'access' in problem && problem.access === 'denied'

export interface FeedbackDraft {
  /** A new one per opening (the diagnostics are read again for it). */
  id: number
  entry: FeedbackEntry
  /** The error it was opened from ("Report this…"). */
  error?: string
  message: string
  /** Null until the user types: the dialog shows the saved address. */
  email: string | null
  /** Sent, all of them: a screenshot leaves the report by being removed. */
  shots: Shot[]
  /** The recording of the window, at most one; sent when there is one. */
  clip: Clip | null
  /** Why the last Start recording did not record: macOS's leave (`RecordingAccess`), or what failed. */
  recordProblem: RecordProblem | null
  /** "App logs" in the report (the recent errors and the app log): in at first, its × takes it out. */
  logs: boolean
  /** How much of the chat on screen goes; null: none (the start). */
  chat: ChatShare | null
}

/**
 * Where Send feedback is: `capturing` (the window being captured, nothing of ours on screen), `form` / `preview` (the
 * dialog), `taking` (the dialog stepped aside, the capture bar up: Take screenshot), `recording` (the dialog stepped aside,
 * the window recorded, the bar's Stop up), `editing` (a screenshot in the editor).
 */
export type FeedbackPhase = 'closed' | 'capturing' | 'form' | 'preview' | 'taking' | 'recording' | 'editing'

export interface FeedbackState {
  phase: FeedbackPhase
  draft: FeedbackDraft | null
  /** The shot in the editor. */
  editing: string | null
  /** When the recording on now started (`performance.now()`), for the bar's time; null before it has. */
  recordingSince: number | null
}

export const feedbackStore = createStore<FeedbackState>({ phase: 'closed', draft: null, editing: null, recordingSince: null })

export const useFeedback = <T>(select: (state: FeedbackState) => T): T => useStore(feedbackStore, select)

let nextDraft = 1

/**
 * A fresh draft: nothing in it but the app logs (decided 2026-12-13: what makes a bug fixable, shown as a tile the user
 * removes in one press). Screenshots and the recording are made by the user, the conversation added by them.
 */
export function newDraft(entry: FeedbackEntry, error?: string): FeedbackDraft {
  return {
    id: nextDraft++,
    entry,
    error,
    message: '',
    email: null,
    shots: [],
    clip: null,
    recordProblem: null,
    logs: true,
    chat: null
  }
}

/** Changes the open draft. */
export function updateDraft(change: (draft: FeedbackDraft) => FeedbackDraft) {
  feedbackStore.set((s) => (s.draft ? { ...s, draft: change(s.draft) } : s))
}

export const setPhase = (phase: FeedbackPhase, editing: string | null = null) => feedbackStore.set((s) => ({ ...s, phase, editing }))

/** A draft can be sent with words, or with no words when it is about an error that goes with it. */
export const canSend = (draft: FeedbackDraft) => !!draft.message.trim() || !!draft.error

/**
 * What goes to main: what is in the draft, of each screenshot only its flattened picture (never `original` or the
 * marks), of the recording only its bytes. "Conversation" only with a chat on screen; the error always.
 */
export function reportOf(draft: FeedbackDraft, email: string, chatId: ChatId | null): FeedbackReport {
  return {
    entry: draft.entry,
    message: draft.message.trim(),
    ...(email.trim() ? { email: email.trim() } : {}),
    screenshots: draft.shots.map((s) => s.png),
    ...(draft.clip ? { recording: { data: draft.clip.data, type: draft.clip.type } } : {}),
    logs: draft.logs,
    ...(draft.chat !== null && chatId ? { chat: { chatId, turns: draft.chat } } : {}),
    ...(draft.error ? { error: draft.error } : {})
  }
}

/** What is kept across a restart (`keepDraft`): the user's words and choices, the screenshots; not the recording. */
export function keptOf(draft: FeedbackDraft): KeptDraft {
  return {
    entry: draft.entry,
    ...(draft.error ? { error: draft.error } : {}),
    message: draft.message,
    email: draft.email,
    shots: draft.shots.map((s) => ({ png: s.png, original: s.original, ...(s.edit ? { edit: s.edit } : {}) })),
    logs: draft.logs,
    chat: draft.chat
  }
}

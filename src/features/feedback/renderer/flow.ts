import type { FeedbackEntry } from '../../../shared/core/feedback'
import type { ChatShare, KeptDraft } from '../shared'
import type { ScreenshotSave } from '../../captures/shared'
import { overlayOpen } from '@/hooks/use-overlay-open'
import { composeCapture, pngDataUrl } from './capture'
import { feedbackClient } from './client'
import { feedbackStore, keptOf, leaveMissing, newDraft, setPhase, updateDraft, type Shot } from './feedback-store'
import { MAX_RECORDING_MS, RecordingRefused, WindowRecording } from './recording'
import { errorMessage } from '@/lib/errors'
import { isMac } from '@/lib/platform'

/** At most this many screenshots (main sends no more). */
export const MAX_SHOTS = 5

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/**
 * Waits until nothing of ours covers the window: an overlay closing (the palette, a menu) and the browser's native view
 * shown again in its place, then two frames for the screen to be painted.
 */
async function settle() {
  for (let i = 0; i < 30 && overlayOpen(); i++) await frame()
  await frame()
  await frame()
}

let shotId = 0

/** The window as it is now, as a new shot; null when it could not be captured. */
async function captureShot(): Promise<Shot | null> {
  try {
    const png = await composeCapture(await feedbackClient.captureWindow())
    const url = pngDataUrl(png)
    return { id: `shot-${++shotId}`, png, url, original: url }
  } catch {
    return null
  }
}

/** "Report this…" on a failed turn or an error toast: the error may be gone by the time the user takes a picture. */
const capturesAtOpen = (entry: FeedbackEntry) => entry === 'turn-error' || entry === 'error-toast'

/**
 * Opens Send feedback from `entry`: the form at once, the user takes the screenshots they want. From "Report this…",
 * the window is captured first (so the screenshot shows the error, not the dialog), removable like any other.
 */
export async function openFeedback(entry: FeedbackEntry, error?: string) {
  if (feedbackStore.get().phase !== 'closed') return
  if (!capturesAtOpen(entry)) {
    feedbackStore.set({ phase: 'form', draft: newDraft(entry, error), editing: null, recordingSince: null })
    return
  }
  feedbackStore.set({ phase: 'capturing', draft: newDraft(entry, error), editing: null, recordingSince: null })
  // A toast's "Report this…": the toast leaves first, so the screenshot shows what it was about.
  if (entry === 'error-toast') await new Promise((resolve) => setTimeout(resolve, 400))
  await settle()
  const shot = await captureShot()
  if (shot) updateDraft((d) => ({ ...d, shots: [shot] }))
  if (feedbackStore.get().phase === 'capturing') setPhase('form')
}

export function closeFeedback() {
  cancelRecording()
  // Sent or dropped: a draft kept for a restart must not come back.
  if (kept) {
    kept = false
    void feedbackClient.takeKeptDraft().catch(() => null)
  }
  const clip = feedbackStore.get().draft?.clip
  if (clip) URL.revokeObjectURL(clip.url)
  feedbackStore.set({ phase: 'closed', draft: null, editing: null, recordingSince: null })
}

/** Take screenshot: the dialog steps aside for the capture bar, so the user sets up what to show; the draft stays. */
export const takeScreenshot = () => setPhase('taking')
export const cancelTake = () => setPhase('form')

/** The capture bar's Capture: the bar goes first, so it is not in the picture. */
export async function captureScreenshot() {
  setPhase('capturing')
  await settle()
  const shot = await captureShot()
  if (shot) updateDraft((d) => ({ ...d, shots: [...d.shots, shot].slice(0, MAX_SHOTS) }))
  setPhase('form')
}

export const editShot = (id: string) => setPhase('editing', id)
export const stopEditing = () => setPhase('form')

/** The editor's Done: the shot becomes the flattened picture, its area and marks kept to edit again. */
export function saveEdit(id: string, save: ScreenshotSave) {
  updateDraft((d) => ({
    ...d,
    shots: d.shots.map((s) =>
      s.id === id ? { ...s, png: save.png, url: pngDataUrl(save.png), edit: { crop: save.edit.crop, marks: save.edit.marks, cssPerPx: save.edit.cssPerPx } } : s
    )
  }))
  setPhase('form')
}

export const removeShot = (id: string) => updateDraft((d) => ({ ...d, shots: d.shots.filter((s) => s.id !== id) }))

let recording: WindowRecording | null = null
let limit: ReturnType<typeof setTimeout> | undefined

/**
 * Record: macOS's leave first (the form says what to do without it), then the dialog steps aside and the window is
 * recorded until Stop, Cancel or `MAX_RECORDING_MS`. The bar with Stop is in the window, so in the video too.
 */
export async function startRecording() {
  if (recording) return
  let access
  try {
    access = await feedbackClient.prepareRecording()
  } catch (err) {
    // Not a missing leave: the steps to one would not help.
    return updateDraft((d) => ({ ...d, recordProblem: { failed: errorMessage(err) } }))
  }
  if (access !== 'granted') return updateDraft((d) => ({ ...d, recordProblem: { access } }))
  feedbackStore.set((s) => ({ ...s, phase: 'recording', recordingSince: null }))
  await settle()
  try {
    recording = await WindowRecording.start(() => void stopRecording())
  } catch (err) {
    updateDraft((d) => ({ ...d, recordProblem: err instanceof RecordingRefused && isMac ? { access: 'denied' } : { failed: errorMessage(err) } }))
    setPhase('form')
    return
  }
  // Closed or cancelled while the recording was starting.
  if (feedbackStore.get().phase !== 'recording') return cancelRecording()
  feedbackStore.set((s) => ({ ...s, recordingSince: performance.now() }))
  limit = setTimeout(() => void stopRecording(), MAX_RECORDING_MS)
}

/** Stop: the clip replaces the last one; back to the form. */
export async function stopRecording() {
  const rec = recording
  if (!rec) return
  recording = null
  clearTimeout(limit)
  const clip = await rec.stop().catch(() => null)
  if (clip)
    updateDraft((d) => {
      if (d.clip) URL.revokeObjectURL(d.clip.url)
      return { ...d, clip, recordProblem: null }
    })
  if (feedbackStore.get().phase === 'recording') setPhase('form')
}

/** Cancel: nothing kept, back to the form. */
export function cancelRecording() {
  recording?.cancel()
  recording = null
  clearTimeout(limit)
  if (feedbackStore.get().phase === 'recording') setPhase('form')
}

/** In or out of the report: the app logs (their tile's ×, Add app logs). */
export const setLogs = (logs: boolean) => updateDraft((d) => ({ ...d, logs }))

/** How much of the conversation goes, or none. */
export const setChat = (chat: ChatShare | null) => updateDraft((d) => ({ ...d, chat }))

export function removeClip() {
  updateDraft((d) => {
    if (d.clip) URL.revokeObjectURL(d.clip.url)
    return { ...d, clip: null }
  })
}

/** Whether the open draft is kept in main for a restart (`keepDraft`). */
let kept = false

/**
 * Keeps the open draft in main until Renshi reopens: turning Screen Recording on in System Settings may quit Renshi
 * (macOS's Quit & Reopen), and the leave works only after a restart.
 */
export async function keepDraft() {
  const draft = feedbackStore.get().draft
  if (!draft) return
  await feedbackClient.keepDraft(keptOf(draft))
  kept = true
}

/** Restart Renshi: the draft kept first, so Send feedback opens again as it was. */
export async function restartForRecording() {
  await keepDraft()
  await feedbackClient.relaunch()
}

/** At launch: the draft kept before Renshi reopened, back in the form as it was (its screenshots included). */
export async function reopenKeptDraft() {
  const draft = await feedbackClient.takeKeptDraft().catch(() => null)
  if (!draft || feedbackStore.get().phase !== 'closed') return
  feedbackStore.set({ phase: 'form', draft: draftOf(draft), editing: null, recordingSince: null })
}

function draftOf(kept: KeptDraft) {
  const shots = kept.shots.map((s): Shot => ({ ...s, id: `shot-${++shotId}`, url: pngDataUrl(s.png) }))
  return { ...newDraft(kept.entry, kept.error), message: kept.message, email: kept.email, shots, logs: kept.logs, chat: kept.chat }
}

/**
 * Back from System Settings (the window focused again) with the steps saying to turn the leave on: says to
 * restart once it is on (macOS lets Renshi use it only then), or clears the row when it already works.
 */
export async function recheckRecordingAccess() {
  if (!leaveMissing(feedbackStore.get().draft?.recordProblem ?? null)) return
  const access = await feedbackClient.recordingAccess().catch(() => 'denied' as const)
  if (access === 'denied') return
  updateDraft((d) => (leaveMissing(d.recordProblem) ? { ...d, recordProblem: access === 'relaunch' ? { access } : null } : d))
}

import type { FeedbackEntry } from '../shared'
import type { ScreenshotSave } from '../../captures/shared'
import { overlayOpen } from '@/hooks/use-overlay-open'
import { composeCapture, pngDataUrl } from './capture'
import { feedbackClient } from './client'
import { feedbackStore, newDraft, setPhase, updateDraft, type Shot } from './feedback-store'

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

/**
 * Opens Send feedback from `entry`: captures the window first (so the screenshot shows the problem, not the dialog),
 * then the form.
 */
export async function openFeedback(entry: FeedbackEntry, error?: string) {
  if (feedbackStore.get().phase !== 'closed') return
  feedbackStore.set({ phase: 'capturing', draft: newDraft(entry, error), editing: null })
  // A toast's "Report this…": the toast leaves first, so the screenshot shows what it was about.
  if (entry === 'error-toast') await new Promise((resolve) => setTimeout(resolve, 400))
  await settle()
  const shot = await captureShot()
  if (shot) updateDraft((d) => ({ ...d, shots: [shot] }))
  if (feedbackStore.get().phase === 'capturing') setPhase('form')
}

export const closeFeedback = () => feedbackStore.set({ phase: 'closed', draft: null, editing: null })

/** Take another: the dialog steps aside for the capture bar; the draft stays. */
export const takeAnother = () => setPhase('taking')
export const cancelTake = () => setPhase('form')

/** The capture bar's Capture: the bar goes first, so it is not in the picture. */
export async function captureAnother() {
  setPhase('capturing')
  await settle()
  const shot = await captureShot()
  if (shot)
    updateDraft((d) => ({ ...d, shots: [...d.shots, shot].slice(0, MAX_SHOTS), rows: { ...d.rows, screenshot: true } }))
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

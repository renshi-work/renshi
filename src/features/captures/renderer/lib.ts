import { ImageIcon, MessageSquareTextIcon, TextSelectIcon, VideoIcon, type LucideIcon } from 'lucide-react'
import type { Capture, Recording, Screenshot, ScreenshotScope } from '../shared'

/** Each kind's icon: a camera for recordings, a speech bubble for element comments, a picture for screenshots, a selection for clips. */
export const CAPTURE_ICONS: Record<Capture['kind'], LucideIcon> = { recording: VideoIcon, annotation: MessageSquareTextIcon, screenshot: ImageIcon, clip: TextSelectIcon }

/** What each kind of capture is called ("Delete this comment?", its pill's card). */
export const CAPTURE_LABELS: Record<Capture['kind'], string> = { recording: 'Recording', annotation: 'Comment', screenshot: 'Screenshot', clip: 'Clip' }

const SCOPE_LABELS: Record<ScreenshotScope, string> = { area: 'Area', visible: 'Visible area', full: 'Full page', image: 'Image' }

/** "Area · 344 × 268": what part of the page a screenshot shows, and how big (CSS pixels; pixels for a pasted image). */
export function screenshotExtent(s: Screenshot): string {
  // An area of a pasted image is still an image to the reader.
  const label = !s.page ? 'Image' : SCOPE_LABELS[s.scope]
  return `${label} · ${s.rect.width} × ${s.rect.height}`
}

/** 83_000 -> "1:23". */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** One fact about a saved recording; `error`: the page errors part, coloured as such. */
export interface RecordingFact {
  text: string
  error?: boolean
}

/**
 * What a saved recording holds, as the row after Stop says it: "0:42 · 6 steps · 1 error". No page error: no errors
 * part; no video: "no video" in place of the length.
 */
export function recordingFacts(r: Pick<Recording, 'video' | 'durationMs' | 'steps' | 'issues'>): RecordingFact[] {
  const facts: RecordingFact[] = r.video
    ? [{ text: formatDuration(r.durationMs) }, { text: count(r.steps.length, 'step') }]
    : [{ text: count(r.steps.length, 'step') }, { text: 'no video' }]
  if (r.issues.length) facts.push({ text: count(r.issues.length, 'error'), error: true })
  return facts
}

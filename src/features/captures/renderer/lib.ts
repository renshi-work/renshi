import { ImageIcon, MessageSquareTextIcon, VideoIcon, type LucideIcon } from 'lucide-react'
import type { Capture, Screenshot, ScreenshotScope } from '../shared'

/** Each kind's icon: a camera for recordings, a speech bubble for element comments, a picture for screenshots. */
export const CAPTURE_ICONS: Record<Capture['kind'], LucideIcon> = { recording: VideoIcon, annotation: MessageSquareTextIcon, screenshot: ImageIcon }

/** What each kind of capture is called ("Delete this comment?", its pill's card). */
export const CAPTURE_LABELS: Record<Capture['kind'], string> = { recording: 'Recording', annotation: 'Comment', screenshot: 'Screenshot' }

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

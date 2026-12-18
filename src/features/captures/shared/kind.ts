import type { SharedKind } from '../../../shared/attachables/kind'
import type { Annotation, Capture, Clip, Recording, Screenshot } from './types'

/** "example.com/checkout": a page's address without its scheme. */
function pageHost(url: string): string {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    return url
  }
}

/** The kinds of Attachable the user captures in the browser: kept, listed in Captures, attachable again to any message. */
export const recordingSharedKind: SharedKind<Recording> = {
  title: () => 'Browser recording',
  pageUrl: (a) => a.startUrl,
  problems: (a) => a.issues.length,
  singleUse: false,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}

export const annotationSharedKind: SharedKind<Annotation> = {
  title: (a) => `Comment on ${a.element.description}`,
  pageUrl: (a) => a.page.url,
  singleUse: false,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}

export const screenshotSharedKind: SharedKind<Screenshot> = {
  title: (a) => (a.page ? a.page.title.trim() || pageHost(a.page.url) || 'Screenshot' : a.name || 'Pasted image'),
  pageUrl: (a) => a.page?.url ?? '',
  singleUse: false,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}

/** The first words of a clip's text (an image's alternative text), else its page's title or address. */
function clipTitle(a: Clip): string {
  const words = (a.text?.value ?? a.alt)?.replace(/\s+/g, ' ').trim()
  if (words) return words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words
  return a.page.title.trim() || pageHost(a.page.url) || (a.clip === 'image' ? 'Image' : 'Selection')
}

export const clipSharedKind: SharedKind<Clip> = {
  title: clipTitle,
  pageUrl: (a) => a.page.url,
  singleUse: false,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}

/** Captured by the user in the browser: what the Captures tab lists (test batches, downloads and uploads have their own tabs). */
export const isCapture = (a: { kind: string }): a is Capture => a.kind === 'recording' || a.kind === 'annotation' || a.kind === 'screenshot' || a.kind === 'clip'

/** Something of a page added to the chat from its right-click menu. */
export const isClip = (a: { kind: string }): a is Clip => a.kind === 'clip'

/** A browser recording (the kind that adds the Captures pill when saved). */
export const isRecording = (a: { kind: string }): a is Recording => a.kind === 'recording'

/** Its name on its pill, its chip, its row and in the message the agent reads (the kind's `title`). */
export function captureTitle(c: Capture): string {
  if (c.kind === 'recording') return recordingSharedKind.title(c)
  if (c.kind === 'annotation') return annotationSharedKind.title(c)
  if (c.kind === 'clip') return clipSharedKind.title(c)
  return screenshotSharedKind.title(c)
}

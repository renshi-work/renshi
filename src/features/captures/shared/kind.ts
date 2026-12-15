import type { SharedKind } from '../../../shared/attachables/kind'
import type { Annotation, Capture, Recording, Screenshot } from './types'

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

/** Captured by the user in the browser: what the Captures tab lists (test batches, downloads and uploads have their own tabs). */
export const isCapture = (a: { kind: string }): a is Capture => a.kind === 'recording' || a.kind === 'annotation' || a.kind === 'screenshot'

/** A browser recording (the kind that adds the Captures pill when saved). */
export const isRecording = (a: { kind: string }): a is Recording => a.kind === 'recording'

/** Its name on its pill, its chip, its row and in the message the agent reads (the kind's `title`). */
export function captureTitle(c: Capture): string {
  if (c.kind === 'recording') return recordingSharedKind.title(c)
  if (c.kind === 'annotation') return annotationSharedKind.title(c)
  return screenshotSharedKind.title(c)
}

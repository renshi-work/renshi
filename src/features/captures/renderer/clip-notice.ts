import type { BrowserId } from '../../../shared/core/ids'

/**
 * The row a browser shows under its toolbar when a clip could not read a picture: the right-clicked image (no clip
 * was made), or `unread` pictures of a selection (the clip went without them). Kept by browser for the launch.
 */
export type ClipNotice = { image: true } | { unread: number }

export type ClipNotices = Partial<Record<BrowserId, ClipNotice>>

/** The captures events that start or end a browser's row. */
export type ClipEvent = { type: 'failed'; browserId: BrowserId } | { type: 'added'; browserId: BrowserId; unread: number }

/** A failed image starts the row; a new clip ends it, or starts it again when some of its pictures could not be read. */
export function clipNoticesAfter(notices: ClipNotices, e: ClipEvent): ClipNotices {
  const next: ClipNotice | undefined = e.type === 'failed' ? { image: true } : e.unread > 0 ? { unread: e.unread } : undefined
  if (!next && !notices[e.browserId]) return notices
  return withNotice(notices, e.browserId, next)
}

/** Dismiss, or a screenshot taken there: the row ends. */
export const clipNoticeCleared = (notices: ClipNotices, browserId: BrowserId): ClipNotices =>
  notices[browserId] ? withNotice(notices, browserId, undefined) : notices

function withNotice(notices: ClipNotices, browserId: BrowserId, notice: ClipNotice | undefined): ClipNotices {
  const next = { ...notices }
  if (notice) next[browserId] = notice
  else delete next[browserId]
  return next
}

/** The row's words. */
export function clipNoticeText(n: ClipNotice): string {
  if ('image' in n) return "Couldn't read this picture. Take a screenshot instead?"
  return n.unread === 1
    ? "Couldn't read a picture of the selection. Take a screenshot instead?"
    : `Couldn't read ${n.unread} pictures of the selection. Take a screenshot instead?`
}

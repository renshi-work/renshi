import type { BrowserId } from '../../../../shared/core/ids'
import type { PreparedExtension } from '../../shared'

/** A consent the workspace asks (the store's "Add to Chrome", Try again), and the browser it was asked in. */
export interface HeldConsent {
  browserId: BrowserId
  prepared: PreparedExtension
  /** The store page's "Add to Chrome" (main's `consent` and `consents`): main keeps one per browser. */
  storePage?: boolean
}

/**
 * A consent joins the queue: the one shown stays until answered and a new one waits behind it (one replaced would
 * never be answered, and its store page would wait for ever); the same question (its token) once. Except a store
 * page's in the same browser: main refused the earlier one when it asked the newer (one per browser), so the newer
 * takes its place.
 */
export function queueConsent(queue: readonly HeldConsent[], held: HeldConsent): HeldConsent[] {
  if (queue.some((c) => c.prepared.token === held.prepared.token)) return [...queue]
  const at = held.storePage ? queue.findIndex((c) => c.storePage && c.browserId === held.browserId) : -1
  if (at === -1) return [...queue, held]
  return [...queue.slice(0, at), held, ...queue.slice(at + 1).filter((c) => !(c.storePage && c.browserId === held.browserId))]
}

/** The consent answered (added or not) leaves the queue. */
export function consentAnswered(queue: readonly HeldConsent[], token: string): HeldConsent[] {
  return queue.filter((c) => c.prepared.token !== token)
}

/**
 * Only the consents of browsers the workspace has stay: a closed browser's is refused by main (`browserClosed`), one of
 * a session left is held there and asked again when it comes back (`consents`). The same queue when nothing went.
 */
export function consentsIn(queue: HeldConsent[], browsers: ReadonlySet<BrowserId>): HeldConsent[] {
  return queue.every((c) => browsers.has(c.browserId)) ? queue : queue.filter((c) => browsers.has(c.browserId))
}

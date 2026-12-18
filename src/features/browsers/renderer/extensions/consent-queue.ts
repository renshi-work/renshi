import type { BrowserId } from '../../../../shared/core/ids'
import type { PreparedExtension } from '../../shared'

/** A consent the workspace asks (the store's "Add to Chrome", Try again), and the browser it was asked in. */
export interface HeldConsent {
  browserId: BrowserId
  prepared: PreparedExtension
}

/**
 * A consent joins the queue: the one shown stays until answered and a new one waits behind it (one replaced would
 * never be answered, and its store page would wait for ever); the same question (its token) once.
 */
export function queueConsent(queue: readonly HeldConsent[], held: HeldConsent): HeldConsent[] {
  return queue.some((c) => c.prepared.token === held.prepared.token) ? [...queue] : [...queue, held]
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

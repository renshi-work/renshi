import { batches } from './batches'
import type { Host } from './host'
import { listings } from './listing'
import { reading } from './reading'

/** The whole of Testing without a screen: the tests, the batches, and what they say. */
export function createTesting(host: Host) {
  const lists = listings(host)
  const runs = batches(host, lists)
  /** A session was deleted: what Testing kept of it goes (its files went with it). */
  const forget = (sessionId: string) => {
    runs.forget(sessionId)
    lists.forget(sessionId)
  }
  return { lists, runs, reads: reading(host, lists, runs), forget }
}
export type Testing = ReturnType<typeof createTesting>

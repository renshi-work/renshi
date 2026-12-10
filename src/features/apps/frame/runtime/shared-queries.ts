import type { SharedQueryState } from '../../shared/frame'
import { QueryCache } from './query-cache'

/** What the frame asks the parent for a keyed query (frame-link.ts sends it as the `query` op). */
export interface QueryLeases {
  /** The key's lease: this page asks (`lease`), or another page's answer that came meanwhile (`answer`). */
  lease(key: string, force: boolean): Promise<{ lease: number } | { answer: Omit<SharedQueryState, 'loading'> }>
  /** The answer, for the app's other pages: its data only when `shared`; otherwise only that the lease is free. */
  answer(key: string, lease: number, answer: { shared: boolean; data?: unknown; error?: string }): void
}

/**
 * Whether a value comes out of a structured clone the same: primitives, `Date`, arrays and plain objects of those. A
 * class instance would lose its prototype in another page, a function would not cross at all: such answers stay in
 * their page.
 */
export function isPlain(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || value === undefined) return true
  const type = typeof value
  if (type === 'string' || type === 'number' || type === 'boolean' || type === 'bigint') return true
  if (type !== 'object') return false
  const object = value as object
  if (seen.has(object)) return false
  seen.add(object)
  if (object instanceof Date) return true
  if (Array.isArray(object)) return object.every((v) => isPlain(v, seen))
  const proto = Object.getPrototypeOf(object) as unknown
  if (proto !== Object.prototype && proto !== null) return false
  if (Object.getOwnPropertySymbols(object).length) return false
  return Object.values(object).every((v) => isPlain(v, seen))
}

/**
 * A frame's mirror of the app's keyed answers (SDK 1.1): every page of an installation runs in a frame of its own, so
 * one question at a time across them goes through the parent's lease (renderer/host/query-share.ts), and an answer is
 * shown by the other pages (`put`) when it survives a structured clone unchanged.
 */
export class SharedQueryCache extends QueryCache {
  constructor(
    build: string,
    private leases: QueryLeases
  ) {
    super(build)
  }

  override fetch(key: string, load: () => Promise<unknown>, options: { fresh?: number; force?: boolean } = {}): Promise<void> {
    return super.fetch(
      key,
      async () => {
        const got = await this.leases.lease(key, !!options.force)
        if ('answer' in got) {
          if (got.answer.error !== undefined) throw new Error(got.answer.error)
          return got.answer.data
        }
        try {
          const data = await load()
          const shared = isPlain(data)
          this.leases.answer(key, got.lease, shared ? { shared, data } : { shared })
          return data
        } catch (err) {
          this.leases.answer(key, got.lease, { shared: true, error: err instanceof Error ? err.message : String(err) })
          throw err
        }
      },
      options
    )
  }
}

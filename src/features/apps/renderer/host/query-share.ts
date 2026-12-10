import type { SharedQueryState } from '../../shared/frame'

/** Answers kept per app beyond those its pages hold, the oldest dropped first (as query-cache.ts keeps). */
const KEPT = 100

type Answer = Omit<SharedQueryState, 'loading'>
type LeaseReply = { lease: number } | { answer: Answer }

interface Lease {
  id: number
  frame: object
  at: number
  /** Pages that asked meanwhile: they take its answer, as a page joins a question on its way in one window. */
  waiting: { frame: object; resolve: (reply: LeaseReply) => void }[]
}

/**
 * SDK 1.1's keyed answers of one app's build across its frames (each page of an installation is a frame of its own):
 * one question at a time per key (`lease`), its answer kept for the next page that opens (`snapshot`) and sent to the
 * others (`broadcast`). The frames keep their own mirror (frame/runtime/shared-queries.ts).
 */
export class QueryShare {
  private answers = new Map<string, { state: SharedQueryState; at: number }>()
  private leases = new Map<string, Lease>()
  private next = 1

  constructor(
    readonly build: string,
    /** An answer for every frame of the app but `from`. */
    private broadcast: (from: object, key: string, state: SharedQueryState, at: number) => void,
    private now: () => number = Date.now
  ) {}

  /** `frame` asks `key`: its own lease, or the answer of the question on its way. */
  lease(frame: object, key: string, force = false): Promise<LeaseReply> {
    const out = this.leases.get(key)
    if (out && !force && out.frame !== frame) return new Promise((resolve) => out.waiting.push({ frame, resolve }))
    return Promise.resolve({ lease: this.grant(key, frame, out?.waiting ?? []) })
  }

  /** `frame`'s answer under `lease` (an older lease's is dropped, as a superseded question's is in one window). */
  answer(frame: object, key: string, lease: number, answer: { shared: boolean } & Answer) {
    const out = this.leases.get(key)
    if (!out || out.id !== lease || out.frame !== frame) return
    if (!answer.shared) return this.release(key, out)
    this.leases.delete(key)
    const before = this.answers.get(key)
    const at = answer.error === undefined ? out.at : (before?.at ?? 0)
    const state: SharedQueryState =
      answer.error === undefined ? { data: answer.data, loading: false } : { ...(before?.state ?? {}), error: answer.error, loading: false }
    this.answers.delete(key)
    this.answers.set(key, { state, at })
    for (const [old] of this.answers) {
      if (this.answers.size <= KEPT) break
      this.answers.delete(old)
    }
    this.broadcast(frame, key, state, at)
    const reply: Answer = answer.error === undefined ? { data: answer.data } : { error: answer.error }
    for (const waiter of out.waiting) waiter.resolve({ answer: reply })
  }

  /** A frame gone: its questions pass to the next page waiting. */
  drop(frame: object) {
    for (const [key, out] of this.leases) {
      out.waiting = out.waiting.filter((w) => w.frame !== frame)
      if (out.frame === frame) this.release(key, out)
    }
  }

  /** Renshi's Reload: every answer is asked again the next time a page wants it; questions on their way are dropped. */
  stale() {
    for (const entry of this.answers.values()) entry.at = 0
    for (const [key, out] of this.leases) this.release(key, out)
  }

  /** What a page opening now shows at once. */
  snapshot(): [string, SharedQueryState, number][] {
    return [...this.answers].map(([key, { state, at }]) => [key, state, at])
  }

  private grant(key: string, frame: object, waiting: Lease['waiting']): number {
    const id = this.next++
    this.leases.set(key, { id, frame, at: this.now(), waiting })
    return id
  }

  /** The lease is free without an answer to share: the first page waiting asks itself, the others wait on it. */
  private release(key: string, out: Lease) {
    this.leases.delete(key)
    const [first, ...rest] = out.waiting
    if (first) first.resolve({ lease: this.grant(key, first.frame, rest) })
  }
}

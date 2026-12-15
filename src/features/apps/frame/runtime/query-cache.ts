/**
 * The answers of `useQuery(load, deps, { key })`, kept per app (`appKey`: an installation or a preview) for as long as
 * Renshi runs: every page of the installation reads them, in the sidebar, in sessions' tabs and in Notifications, so a
 * view opened again shows what it had at once and asks again quietly. A new build starts empty (the data's shape may
 * have changed with the code).
 */

export interface QueryState {
  data?: unknown
  error?: string
  loading: boolean
}

interface Entry {
  state: QueryState
  /** When the data it shows was asked for; 0 = never, or marked stale (Reload). */
  at: number
  /** Bumped by each run: the answer of a run that another one followed is dropped. */
  run: number
  running?: Promise<void>
  listeners: Set<() => void>
}

const LOADING: QueryState = { loading: true }
/** Answers kept per app beyond those on screen, the least recently used dropped first. */
const KEPT = 100

/** The query's place in the cache: its name and what it depends on (JSON values). */
export const queryCacheKey = (key: string, deps: readonly unknown[]) => JSON.stringify([key, ...deps])

export class QueryCache {
  private entries = new Map<string, Entry>()

  constructor(
    /** The build whose code filled it. */
    readonly build: string,
    private now: () => number = Date.now
  ) {}

  /** What the query shows now; one object per change, for useSyncExternalStore. */
  state(key: string): QueryState {
    return this.entries.get(key)?.state ?? LOADING
  }

  subscribe(key: string, listener: () => void): () => void {
    const entry = this.touch(key)
    entry.listeners.add(listener)
    return () => {
      entry.listeners.delete(listener)
      this.trim()
    }
  }

  /**
   * Asks `load` unless an answer younger than `fresh` ms is there (`force`: ask anyway) or a question is on its way
   * (it is joined). The data stays while it runs and when it fails.
   */
  fetch(key: string, load: () => Promise<unknown>, { fresh = 0, force = false }: { fresh?: number; force?: boolean } = {}): Promise<void> {
    const entry = this.touch(key)
    if (entry.running && !force) return entry.running
    if (!force && entry.at && 'data' in entry.state && this.now() - entry.at < fresh) return Promise.resolve()
    const run = ++entry.run
    const at = this.now()
    this.set(entry, { ...entry.state, loading: true })
    const running = load().then(
      (data) => {
        if (entry.run !== run) return
        entry.at = at
        this.set(entry, { data, loading: false })
      },
      (err: unknown) => {
        if (entry.run !== run) return
        this.set(entry, { ...entry.state, error: err instanceof Error ? err.message : String(err), loading: false })
      }
    )
    entry.running = running.finally(() => {
      if (entry.run === run) entry.running = undefined
    })
    return entry.running
  }

  /**
   * An answer another page of the app got (the app's frames share them, shared-queries.ts): shown as if this page had
   * asked at `at`. A question of its own on its way stays on its way.
   */
  put(key: string, state: QueryState, at: number) {
    const entry = this.touch(key)
    if (state.error === undefined && 'data' in state) entry.at = at
    this.set(entry, { ...state, loading: !!entry.running })
  }

  /**
   * Renshi's Reload: every answer is asked again the next time a page wants it, still shown meanwhile. `asking`: this page
   * asks again at once, so one that has no answer yet stays loading (never a moment that reads as "nothing there").
   */
  stale(asking = false) {
    for (const entry of this.entries.values()) {
      entry.at = 0
      if (!entry.running) continue
      // Its answer may predate what made the user reload.
      entry.running = undefined
      entry.run++
      this.set(entry, { ...entry.state, loading: asking && !('data' in entry.state) && entry.state.error === undefined })
    }
  }

  /** Drops the answers no page reads: one that makes a page throw as it opens would never be asked again. */
  forget() {
    for (const [key, entry] of this.entries) if (!entry.listeners.size) this.entries.delete(key)
  }

  get size() {
    return this.entries.size
  }

  private set(entry: Entry, state: QueryState) {
    entry.state = state
    for (const l of [...entry.listeners]) l()
  }

  /** The entry, moved to the end (the most recently used). */
  private touch(key: string): Entry {
    const entry = this.entries.get(key) ?? { state: LOADING, at: 0, run: 0, listeners: new Set() }
    this.entries.delete(key)
    this.entries.set(key, entry)
    this.trim(key)
    return entry
  }

  private trim(keep?: string) {
    if (this.entries.size <= KEPT) return
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= KEPT) break
      if (key !== keep && !entry.listeners.size && !entry.running) this.entries.delete(key)
    }
  }
}

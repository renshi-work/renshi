/** How long a chat's older Playwright connection must have been quiet before a new one of the chat closes it. */
export const IDLE_BEFORE_SUPERSEDED_MS = 2 * 60_000

export interface BrowserConnection<T> {
  transport: T
  sessionId: string
  chatId: string
}

interface Entry<T> extends BrowserConnection<T> {
  /** Tool calls running on it now. */
  inFlight: number
  /** When it last saw a request. */
  seenAt: number
}

/**
 * The live Playwright MCP connections, by MCP session id. An agent process holds one; a new process makes another (Codex
 * makes one per turn), and the CLIs may never say goodbye. So when a chat opens a connection, its older ones that run
 * no call and saw no request for `IDLE_BEFORE_SUPERSEDED_MS` are superseded: closed by the ToolServer. A client that
 * still used one gets a 404 and connects again. A chat's only connection is never closed this way.
 */
export class BrowserConnections<T> {
  private entries = new Map<string, Entry<T>>()

  constructor(private readonly now: () => number = Date.now) {}

  add(id: string, connection: BrowserConnection<T>) {
    this.entries.set(id, { ...connection, inFlight: 0, seenAt: this.now() })
  }

  get(id: string): BrowserConnection<T> | undefined {
    return this.entries.get(id)
  }

  delete(id: string) {
    this.entries.delete(id)
  }

  /** A request reached the connection. */
  seen(id: string) {
    const entry = this.entries.get(id)
    if (entry) entry.seenAt = this.now()
  }

  /** A tool call starts on the connection; the function returned ends it (once, however often it is called). */
  call(id: string): () => void {
    const entry = this.entries.get(id)
    if (!entry) return () => {}
    entry.inFlight++
    entry.seenAt = this.now()
    let ended = false
    return () => {
      if (ended) return
      ended = true
      entry.inFlight--
      entry.seenAt = this.now()
    }
  }

  /** The ids of the chat's connections other than `newest` that a new connection supersedes. */
  superseded(chatId: string, newest: string): string[] {
    const now = this.now()
    return [...this.entries]
      .filter(([id, e]) => id !== newest && e.chatId === chatId && e.inFlight === 0 && now - e.seenAt >= IDLE_BEFORE_SUPERSEDED_MS)
      .map(([id]) => id)
  }

  /** Removes and returns the connections that `match`. */
  take(match: (connection: BrowserConnection<T>) => boolean): BrowserConnection<T>[] {
    const taken: BrowserConnection<T>[] = []
    for (const [id, entry] of this.entries) {
      if (!match(entry)) continue
      this.entries.delete(id)
      taken.push(entry)
    }
    return taken
  }
}

import type { Debugger, WebContents } from 'electron'

/**
 * A CDP event of the page (`sessionId` unset) or of a session attached under it. Electron hands `params` over untyped:
 * the listener says which fields it reads.
 */
export type CdpListener = (method: string, params: never, sessionId?: string) => void

/**
 * One user's hold on a tab's `webContents.debugger` (the browser's emulation, a recording, the element picker, the
 * agent's browser): every user goes through a lease, never `attach` / `detach` itself.
 */
export interface DebuggerLease {
  /** The debugger is attached now (the page closing or DevTools can end the session under a lease). */
  readonly attached: boolean
  /** A CDP command on the page, or on a session attached under it; attaches the debugger first if needed. */
  send<T = unknown>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T>
  /** Calls back with every CDP event until the returned function or `release` removes it. */
  onEvent(listener: CdpListener): () => void
  /** Calls back when the debugger's session ends under the lease (the page closed, DevTools took it), until removed. */
  onDetach(listener: () => void): () => void
  /** Ends the hold (again: nothing). After the last one, the debugger detaches on the next turn. */
  release(): void
}

/** The page a lease attaches to: Electron's `WebContents` in the app, a fake in the tests. */
export type LeasedPage = Pick<WebContents, 'isDestroyed'> & {
  debugger: Pick<Debugger, 'isAttached' | 'attach' | 'detach' | 'sendCommand' | 'on' | 'removeListener'>
}

/** What the leases of one page share. */
interface Hold {
  count: number
  /** A debugger event is being handled in this turn: commands wait for the next one (`queue`). */
  inEvent: boolean
  /** Commands sent during an event's turn, in order, run on the next turn. */
  queue: (() => void)[]
}

/** The leases held on each page. */
const holds = new WeakMap<LeasedPage, Hold>()

/**
 * Takes a lease on `page`'s debugger, shared by everyone who uses it: the first command attaches it, the last release
 * detaches it. The detach waits for the next turn (`setImmediate`): Electron crashes when a debugger detaches inside
 * its own `message` or `detach` handler, and a release can come from a promise settled there. Commands too: one sent
 * while an event of the page's debugger is handled (by a listener, or a promise it settled) waits for the next turn,
 * in order with the ones sent after it (the POC of browser extensions saw Electron crash once on such a command).
 */
export function debuggerLease(page: LeasedPage): DebuggerLease {
  const dbg = page.debugger
  let hold = holds.get(page)
  if (!hold) holds.set(page, (hold = { count: 0, inEvent: false, queue: [] }))
  const shared = hold
  shared.count++
  let held = true
  const listeners = new Map<(...args: never[]) => void, 'message' | 'detach'>()

  /** An event of the debugger is handled now: what is sent until the turn ends goes out on the next one. */
  const eventTurn = () => {
    if (shared.inEvent) return
    shared.inEvent = true
    setImmediate(() => {
      shared.inEvent = false
      for (const run of shared.queue.splice(0)) run()
    })
  }
  const command = <T>(method: string, params: Record<string, unknown> | undefined, sessionId: string | undefined): Promise<T> => {
    try {
      if (!dbg.isAttached()) dbg.attach('1.3')
    } catch (err) {
      return Promise.reject(err)
    }
    return dbg.sendCommand(method, params ?? {}, sessionId) as Promise<T>
  }

  const off = (wrapped: (...args: never[]) => void) => {
    const name = listeners.get(wrapped)
    if (!name) return
    listeners.delete(wrapped)
    dbg.removeListener(name as 'message', wrapped as never)
  }

  return {
    get attached() {
      return !page.isDestroyed() && dbg.isAttached()
    },
    send<T>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T> {
      if (!held) return Promise.reject(new Error('This debugger lease was released.'))
      if (!shared.inEvent && !shared.queue.length) return command<T>(method, params, sessionId)
      return new Promise<T>((resolve, reject) => {
        shared.queue.push(() => {
          if (page.isDestroyed()) return reject(new Error('The page went away.'))
          command<T>(method, params, sessionId).then(resolve, reject)
        })
      })
    },
    onEvent(listener: CdpListener) {
      const wrapped = (_event: unknown, method: string, params: unknown, sessionId?: string) => {
        eventTurn()
        listener(method, params as never, sessionId)
      }
      listeners.set(wrapped, 'message')
      dbg.on('message', wrapped as never)
      return () => off(wrapped)
    },
    onDetach(listener: () => void) {
      const wrapped = () => {
        eventTurn()
        listener()
      }
      listeners.set(wrapped, 'detach')
      dbg.on('detach', wrapped)
      return () => off(wrapped)
    },
    release() {
      if (!held) return
      held = false
      for (const wrapped of [...listeners.keys()]) off(wrapped)
      if (--shared.count > 0) return
      setImmediate(() => {
        if (shared.count > 0 || page.isDestroyed()) return
        try {
          if (dbg.isAttached()) dbg.detach()
        } catch {
          /* the page went away meanwhile */
        }
      })
    }
  }
}

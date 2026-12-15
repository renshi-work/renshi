/** What the window's page load needs from the window: whether it is gone (closed, the app quitting). */
export interface LoadTarget {
  isDestroyed(): boolean
}

export interface LoadWindowPageOptions {
  /** `loadURL` (the dev server) or `loadFile` (a build). */
  load: () => Promise<void>
  /** Telemetry: gets a path-free error. */
  report: (error: Error) => void
  /** The local log: may name the file. */
  log: (...args: unknown[]) => void
  /** Before the one retry. */
  delayMs?: number
}

const CODE = /\b(ERR_[A-Z0-9_]+)\s*\((-?\d+)\)/

/** Chromium's code in a failed load's error (`ERR_FAILED (-2)`), without the URL Electron's message names. */
export function loadErrorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const { code, errno } = err as { code?: unknown; errno?: unknown }
    if (typeof code === 'string' && /^ERR_[A-Z0-9_]+$/.test(code) && typeof errno === 'number') return `${code} (${errno})`
  }
  const match = CODE.exec(err instanceof Error ? err.message : String(err))
  return match ? `${match[1]} (${match[2]})` : 'ERR_UNKNOWN'
}

/**
 * Loads the window's page without ever throwing, so a failed load never stops startup: nothing when the window is
 * gone, one retry after `delayMs` (a build being rewritten), then a local log and one path-free report.
 */
export async function loadWindowPage(target: LoadTarget, { load, report, log, delayMs = 500 }: LoadWindowPageOptions): Promise<void> {
  let last: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, delayMs))
    if (target.isDestroyed()) return
    try {
      await load()
      return
    } catch (err) {
      if (target.isDestroyed()) return
      last = err
    }
  }
  log('The window could not load its page:', last)
  report(new Error(`The window could not load its page: ${loadErrorCode(last)}`))
}

/** The window's contents, as `onWindowReload` hears them (`WebContents`). */
export interface NavigationSource {
  on(event: 'did-navigate', listener: () => void): unknown
}

/**
 * Calls `reloaded` each time the window's document is replaced, not for its first one. `did-navigate` is the window's
 * own new document only (no frame, no embedded page, no in-page navigation) and comes as it is committed: after all the
 * old document sent, before the new one's scripts run, so nothing the new interface sets is undone.
 */
export function onWindowReload(contents: NavigationSource, reloaded: () => void): void {
  let first = true
  contents.on('did-navigate', () => {
    if (!first) reloaded()
    first = false
  })
}

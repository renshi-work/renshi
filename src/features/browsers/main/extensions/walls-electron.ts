import { app, ipcMain, webContents, type Session, type WebContents } from 'electron'
import { extensionPreload } from './preloads'
import { ExtensionUiMarker, type Marking, type WalledPage } from './walls-dom'

/**
 * The walls' calls on Electron (task C), apart so `walls.ts` is tested in Node on fakes: the preload's registration, the
 * frames' synchronous question (one `ipcMain` channel for the app), the DOM marker of a tab.
 */

/** What the walls use of a service worker (Electron's `ServiceWorkerMain`). */
export interface WallWorker {
  readonly scope: string
  readonly ipc: { handle(channel: string, listener: () => unknown): void; removeHandler(channel: string): void }
  send(channel: string, ...args: unknown[]): void
  isDestroyed?(): boolean
}

/** What the walls use of an identity's session (Electron's `Session`). */
export interface WallSession {
  readonly serviceWorkers: {
    on(event: 'running-status-changed', listener: (details: { versionId: number; runningStatus: string }) => void): unknown
    getAllRunning(): Record<number, { scope: string }>
    getWorkerFromVersionID(versionId: number): WallWorker | undefined
  }
  readonly extensions?: { getAllExtensions(): { id: string }[] }
}

/** The DOM wall of one tab, as the walls drive it (`ExtensionUiMarker`). */
export interface TabMarker {
  watch(): void
  setIds(ids: ReadonlySet<string>): Promise<void>
  close(clear?: boolean): Promise<void>
}

export interface WallsSeam {
  /** Registers the walls' preload on the session: extensions' service workers and pages. */
  registerPreload(session: WallSession): void
  /** Refuses, in every contents of the session, an extension's sub-frame the preload would not run in. */
  guardSubFrames(session: WallSession): void
  /** Answers each frame's synchronous question with `answer(its session, its frame's address)`, until the returned call. */
  answerFrames(answer: (session: unknown, url: string) => number[] | null): () => void
  /** The DOM wall of a tab. */
  marker(page: WalledPage, marking: Marking): TabMarker
}

/**
 * Electron runs a session's frame preloads in a sub-frame only where `nodeIntegrationInSubFrames` is set (Renshi's
 * identity tabs, `browser.ts`): elsewhere (the library's popups, a window of another part) an extension's page in a
 * sub-frame would have its `chrome` unwrapped. Refused there: true when the navigation is to be cancelled.
 */
export function refusesExtensionSubFrame(isMainFrame: boolean, url: string, subFramePreloads: boolean | undefined): boolean {
  return !isMainFrame && /^chrome-extension:/i.test(url) && subFramePreloads !== true
}

const CHANNEL = 'renshi-ext-wall-sync'
const guardedSessions = new WeakSet<object>()
const answerers = new Set<(session: unknown, url: string) => number[] | null>()
let listening = false

export const electronWalls: WallsSeam = {
  registerPreload(session) {
    const ses = session as unknown as Session
    const have = new Set(ses.getPreloadScripts().map((p) => p.id))
    const filePath = extensionPreload('walls')
    for (const type of ['service-worker', 'frame'] as const) {
      const id = `renshi-extension-walls-${type}`
      if (have.has(id)) continue
      try {
        ses.registerPreloadScript({ id, type, filePath, matches: ['chrome-extension://*/*'] })
      } catch {
        // A version that refuses the pattern: everywhere, the preload itself returns outside an extension.
        ses.registerPreloadScript({ id, type, filePath })
      }
    }
  },
  guardSubFrames(session) {
    const ses = session as unknown as Session
    if (guardedSessions.has(ses)) return
    guardedSessions.add(ses)
    const guard = (wc: WebContents) => {
      if (wc.session !== ses) return
      const refuse = (event: { isMainFrame: boolean; url: string; preventDefault(): void }) => {
        // Untyped in Electron 45, there at run time; gone in a later version: refused (fail closed).
        const prefs = (wc as WebContents & { getLastWebPreferences?(): { nodeIntegrationInSubFrames?: boolean } | null }).getLastWebPreferences?.()
        if (!refusesExtensionSubFrame(event.isMainFrame, event.url, prefs?.nodeIntegrationInSubFrames)) return
        event.preventDefault()
        console.warn('[renshi wall] an extension page refused in a sub-frame the walls do not reach')
      }
      wc.on('will-frame-navigate', refuse)
      wc.on('will-redirect', refuse)
    }
    for (const wc of webContents.getAllWebContents()) guard(wc)
    app.on('web-contents-created', (_event, wc) => guard(wc))
  },
  answerFrames(answer) {
    answerers.add(answer)
    if (!listening) {
      listening = true
      ipcMain.on(CHANNEL, (event) => {
        const url = event.senderFrame?.url ?? ''
        let ids: number[] | null = null
        for (const a of answerers) if ((ids = a(event.sender.session, url))) break
        event.returnValue = ids ?? []
      })
    }
    return () => void answerers.delete(answer)
  },
  marker: (page, marking) => new ExtensionUiMarker(page, marking)
}

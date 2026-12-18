import { ipcMain, type Session } from 'electron'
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
  /** Answers each frame's synchronous question with `answer(its session, its frame's address)`, until the returned call. */
  answerFrames(answer: (session: unknown, url: string) => number[] | null): () => void
  /** The DOM wall of a tab. */
  marker(page: WalledPage, marking: Marking): TabMarker
}

const CHANNEL = 'renshi-ext-wall-sync'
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

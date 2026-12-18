import type { Session, WebContents } from 'electron'
import type { BrowserSettings } from '../identities/types'
import type { ExtensionParts } from './parts'
import type { ExtensionsHost } from './types'
import { WALL_ATTRIBUTE } from './walls-dom'
import { electronWalls, type TabMarker, type WallSession, type WallsSeam, type WallWorker } from './walls-electron'
import { exposeWallsForTry } from './walls-try'

/** The preload's channels (`src/preload/extensions/walls-world.ts`, `WALL_CHANNELS`; `walls.test.ts` holds them equal). */
export const WALL_CHANNELS = { push: 'renshi-ext-wall', ask: 'renshi-ext-wall-get', askSync: 'renshi-ext-wall-sync' } as const

/** An extension's id from its address (a worker's scope, a page's URL). */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/([a-p]{32})(\/|$)/

/** A tab the walls hold up in: what they use of Electron's `WebContents`. */
export type WalledTab = Pick<WebContents, 'id' | 'isDestroyed' | 'once' | 'debugger'>

/** One identity's walls: its tabs in browsers a chat controls, its extensions' workers, the DOM walls up. */
interface IdentityWalls {
  session: WallSession | null
  /** The controlled tabs (webContents ids, which are the extensions' tab ids), with their DOM wall while one is up. */
  controlled: Map<number, { tab: WalledTab; marker: TabMarker | null }>
  /** The extensions' running service workers, by version id: told which tabs they may not reach. */
  workers: Map<number, { extensionId: string; worker: WallWorker }>
  /** The extensions walled off in controlled tabs, as last applied. */
  walled: ReadonlySet<string>
}

/**
 * Task C (docs/architecture/browser-extensions-plan.md): in a browser a chat controls, from given until taken back,
 * every extension without "Agents can use it" is hidden in that browser's tabs (`dom`, `walls-dom.ts`) and cut off from
 * them (`messages`, the preload `src/preload/extensions/walls.ts`); the other browsers on the identity are untouched.
 * Whatever the switch, the agent never reaches extensions' pages, frames, targets or network events (`cdp-bridge.ts`),
 * and its screenshots leave their drawing out (`withoutExtensionUi`). Fail closed: an extension loaded on the identity
 * that settings do not say agents can use is walled. No `webRequest` handler: it would silence the extensions' own.
 */
export class ExtensionWalls {
  private identities = new Map<string, IdentityWalls>()
  /** The tabs whose end the walls hear (once each, however often given and taken). */
  private heard = new WeakSet<object>()
  /** The frames' synchronous question, answered from the first identity prepared (no walls preload runs before). */
  private offFrames: (() => void) | null = null

  constructor(
    private host: ExtensionsHost,
    private parts: ExtensionParts,
    private seam: WallsSeam = electronWalls
  ) {
    void this.parts
    exposeWallsForTry(this)
  }

  private walls(identity: string): IdentityWalls {
    let walls = this.identities.get(identity)
    if (!walls) this.identities.set(identity, (walls = { session: null, controlled: new Map(), workers: new Map(), walled: new Set() }))
    return walls
  }

  /** The extensions of the identity agents may use: "Agents can use it" in settings. */
  private allowed(identity: string, settings = this.host.settings()): Set<string> {
    const extensions = settings.browserIdentities.find((i) => i.id === identity)?.extensions ?? []
    return new Set(extensions.filter((e) => e.agents).map((e) => e.id))
  }

  /** The extensions walled off in its controlled tabs: those of settings and those loaded, but the allowed ones. */
  private walledIds(identity: string, settings = this.host.settings()): Set<string> {
    const walls = this.identities.get(identity)
    const allowed = this.allowed(identity, settings)
    const ids = new Set((settings.browserIdentities.find((i) => i.id === identity)?.extensions ?? []).map((e) => e.id))
    for (const e of walls?.session?.extensions?.getAllExtensions() ?? []) ids.add(e.id)
    for (const id of allowed) ids.delete(id)
    return ids
  }

  /** The tabs `extensionId` may not reach: every controlled one, none for an extension agents can use. */
  idsFor(identity: string, extensionId: string): number[] {
    const walls = this.identities.get(identity)
    if (!walls || this.allowed(identity).has(extensionId)) return []
    return [...walls.controlled.keys()]
  }

  /** Sets the walls up on an identity's session, once, before its extensions load (their preload, the workers' ears). */
  prepare(identity: string, session: Session) {
    const walls = this.walls(identity)
    if (walls.session) return
    const ses = session as unknown as WallSession
    walls.session = ses
    this.offFrames ??= this.seam.answerFrames((session, url) => this.answerFrame(session, url))
    this.seam.guardSubFrames(ses)
    this.seam.registerPreload(ses)
    ses.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => {
      if (runningStatus === 'stopped') walls.workers.delete(versionId)
      else this.attachWorker(identity, versionId)
    })
    for (const versionId of Object.keys(ses.serviceWorkers.getAllRunning())) this.attachWorker(identity, Number(versionId))
    this.follow(identity)
  }

  /** A service worker of the identity started: if an extension's, it answers its question and hears every change. */
  private attachWorker(identity: string, versionId: number) {
    const walls = this.walls(identity)
    if (walls.workers.has(versionId) || !walls.session) return
    let worker: WallWorker | undefined
    try {
      worker = walls.session.serviceWorkers.getWorkerFromVersionID(versionId)
    } catch {
      return
    }
    const extensionId = EXTENSION_ORIGIN.exec(worker?.scope ?? '')?.[1]
    if (!worker || !extensionId) return
    try {
      worker.ipc.removeHandler(WALL_CHANNELS.ask)
      worker.ipc.handle(WALL_CHANNELS.ask, () => this.idsFor(identity, extensionId))
    } catch {
      return
    }
    walls.workers.set(versionId, { extensionId, worker })
    this.tell(identity, versionId)
  }

  /** Pushes the walled tabs to one worker (or every worker of the identity). */
  private tell(identity: string, only?: number) {
    const walls = this.walls(identity)
    for (const [versionId, { extensionId, worker }] of walls.workers) {
      if (only !== undefined && versionId !== only) continue
      try {
        if (worker.isDestroyed?.()) throw new Error('gone')
        worker.send(WALL_CHANNELS.push, this.idsFor(identity, extensionId))
      } catch {
        walls.workers.delete(versionId)
      }
    }
  }

  /** A frame's question (sync): the tabs its extension may not reach, or null when its session is none of ours. */
  private answerFrame(session: unknown, url: string): number[] | null {
    for (const [identity, walls] of this.identities) {
      if (!walls.session || walls.session !== session) continue
      const extensionId = EXTENSION_ORIGIN.exec(url)?.[1]
      // A frame of the identity that is no extension's page (it would not ask): walled everywhere, to be safe.
      return extensionId ? this.idsFor(identity, extensionId) : [...walls.controlled.keys()]
    }
    return null
  }

  /** A tab of the identity is now in a browser a chat controls (`on`), or no longer. */
  setControlled(identity: string, wc: WebContents, on: boolean) {
    const tab = wc as WalledTab
    if (tab.isDestroyed()) return
    const walls = this.walls(identity)
    const id = tab.id
    if (walls.controlled.has(id) === on) return
    if (on) {
      walls.controlled.set(id, { tab, marker: null })
      if (!this.heard.has(tab)) {
        this.heard.add(tab)
        tab.once('destroyed', () => {
          const entry = walls.controlled.get(id)
          if (entry?.tab !== tab) return
          walls.controlled.delete(id)
          void entry.marker?.close(false)
          this.tell(identity)
        })
      }
    } else {
      const entry = walls.controlled.get(id)
      walls.controlled.delete(id)
      void entry?.marker?.close()
    }
    this.tell(identity)
    this.follow(identity)
  }

  /**
   * The DOM walls follow the extensions walled off: up in every controlled tab while there is one (new marks, old ones
   * taken off when an extension became usable by agents), none while there is nothing to hide.
   */
  private follow(identity: string, settings = this.host.settings()) {
    const walls = this.walls(identity)
    const walled = this.walledIds(identity, settings)
    const changed = walled.size !== walls.walled.size || [...walled].some((id) => !walls.walled.has(id))
    walls.walled = walled
    for (const entry of walls.controlled.values()) {
      if (!walled.size) {
        void entry.marker?.close()
        entry.marker = null
      } else if (!entry.marker) {
        entry.marker = this.seam.marker(entry.tab as unknown as Parameters<WallsSeam['marker']>[0], { attribute: WALL_ATTRIBUTE, ids: walled, how: 'none' })
        entry.marker.watch()
      } else if (changed) void entry.marker.setIds(walled)
    }
  }

  /** The settings changed: "Agents can use it" may have moved, so the walls of every controlled tab follow. */
  settingsChanged(settings: BrowserSettings) {
    for (const identity of this.identities.keys()) {
      this.tell(identity)
      this.follow(identity, settings)
    }
  }

  /** What the walls hold now (the try check's evidence): per identity, the controlled tabs, the workers and what they are told. */
  snapshot() {
    return [...this.identities].map(([identity, walls]) => ({
      identity,
      prepared: !!walls.session,
      controlled: [...walls.controlled.keys()],
      walled: [...walls.walled],
      markers: [...walls.controlled.values()].filter((e) => e.marker).length,
      workers: [...walls.workers.values()].map(({ extensionId }) => ({ extensionId, told: this.idsFor(identity, extensionId) }))
    }))
  }

  dispose() {
    this.offFrames?.()
    this.offFrames = null
    for (const walls of this.identities.values()) for (const entry of walls.controlled.values()) void entry.marker?.close()
  }
}

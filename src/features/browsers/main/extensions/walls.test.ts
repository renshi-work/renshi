import { describe, expect, it } from 'vitest'
import { WALL_CHANNELS as PRELOAD_CHANNELS } from '../../../../preload/extensions/walls-world'
import type { IdentityExtension } from '../../shared'
import type { BrowserSettings } from '../identities/types'
import type { ExtensionsHost } from './types'
import { ExtensionWalls, WALL_CHANNELS } from './walls'
import type { Marking } from './walls-dom'
import { refusesExtensionSubFrame, type TabMarker, type WallSession, type WallWorker, type WallsSeam } from './walls-electron'

const VAULT = 'a'.repeat(32)
const DARK = 'b'.repeat(32)

const extension = (id: string, more: Partial<IdentityExtension> = {}): IdentityExtension => ({
  id,
  name: id === VAULT ? 'Fake Vault' : 'Dark',
  version: '1.0.0',
  source: { kind: 'unpacked', path: '/x' },
  addedAt: 1,
  granted: [],
  ...more
} as IdentityExtension)

/** A worker as Electron's ServiceWorkerMain: what it was pushed, the handler main set. */
function fakeWorker(scope: string) {
  const pushed: number[][] = []
  const handlers = new Map<string, () => unknown>()
  const worker: WallWorker = {
    scope,
    ipc: { handle: (channel, listener) => void handlers.set(channel, listener), removeHandler: (channel) => void handlers.delete(channel) },
    send: (channel, ids) => void (channel === WALL_CHANNELS.push && pushed.push(ids as number[]))
  }
  return { worker, pushed, ask: () => handlers.get(WALL_CHANNELS.ask)?.() as number[] }
}

/** An identity's session: running workers, the running-status event, its loaded extensions. */
function fakeSession(loaded: string[] = []) {
  const workers = new Map<number, WallWorker>()
  let status: ((d: { versionId: number; runningStatus: string }) => void) | null = null
  const session: WallSession = {
    serviceWorkers: {
      on: (_event, listener) => (status = listener),
      getAllRunning: () => Object.fromEntries([...workers].map(([v, w]) => [v, { scope: w.scope }])),
      getWorkerFromVersionID: (v) => workers.get(v)
    },
    extensions: { getAllExtensions: () => loaded.map((id) => ({ id })) }
  }
  return {
    session,
    run: (versionId: number, worker: WallWorker, running = true) => {
      workers.set(versionId, worker)
      if (running) status?.({ versionId, runningStatus: 'running' })
    },
    stop: (versionId: number) => {
      workers.delete(versionId)
      status?.({ versionId, runningStatus: 'stopped' })
    }
  }
}

function fakeTab(id: number) {
  let destroyed = false
  const ends: (() => void)[] = []
  const tab = { id, isDestroyed: () => destroyed, once: (_e: string, f: () => void) => void ends.push(f), debugger: {} }
  return { tab: tab as never, end: () => ((destroyed = true), ends.forEach((f) => f())), ends }
}

function setup(extensions: Record<string, IdentityExtension[]> = { work: [extension(VAULT), extension(DARK)] }) {
  let settings: BrowserSettings = {
    browserIdentities: Object.entries(extensions).map(([id, list]) => ({ id, name: id, createdAt: 1, extensions: list }))
  } as unknown as BrowserSettings
  const preloads: unknown[] = []
  const guarded: unknown[] = []
  const markers: { marking: Marking; ids: string[][]; closed: boolean; watching: boolean }[] = []
  let frames: ((session: unknown, url: string) => number[] | null) | null = null
  const seam: WallsSeam = {
    registerPreload: (session) => void preloads.push(session),
    guardSubFrames: (session) => void guarded.push(session),
    answerFrames: (answer) => ((frames = answer), () => (frames = null)),
    marker: (_page, marking) => {
      const m = { marking, ids: [[...(marking.ids ?? [])].sort()], closed: false, watching: false }
      markers.push(m)
      const marker: TabMarker = {
        watch: () => void (m.watching = true),
        setIds: async (ids) => void m.ids.push([...ids].sort()),
        close: async () => void (m.closed = true)
      }
      return marker
    }
  }
  const host = { settings: () => settings } as unknown as ExtensionsHost
  const walls = new ExtensionWalls(host, {} as never, seam)
  const change = (next: Record<string, IdentityExtension[]>) => {
    settings = { browserIdentities: Object.entries(next).map(([id, list]) => ({ id, name: id, createdAt: 1, extensions: list })) } as unknown as BrowserSettings
    walls.settingsChanged(settings)
  }
  return { walls, preloads, guarded, markers, frame: (session: unknown, url: string) => frames?.(session, url) ?? null, change }
}

describe('ExtensionWalls', () => {
  it('speaks the preload’s channels', () => {
    expect(WALL_CHANNELS).toEqual(PRELOAD_CHANNELS)
  })

  it("tells an extension's workers the controlled tabs, from given until taken back, a new tab too", () => {
    const { walls, preloads, guarded } = setup()
    const work = fakeSession()
    const vault = fakeWorker(`chrome-extension://${VAULT}/`)
    const site = fakeWorker('https://site.test/')
    work.run(1, vault.worker, false)
    work.run(2, site.worker, false)
    walls.prepare('work', work.session as never)
    walls.prepare('work', work.session as never)
    expect(preloads).toEqual([work.session])
    expect(guarded).toEqual([work.session])
    // A site's own service worker is none of the walls' business.
    expect(site.pushed).toEqual([])
    expect(vault.pushed).toEqual([[]])
    expect(vault.ask()).toEqual([])
    const a = fakeTab(11)
    walls.setControlled('work', a.tab, true)
    expect(vault.pushed.at(-1)).toEqual([11])
    expect(vault.ask()).toEqual([11])
    // A tab opened while controlled; again for the same tab: nothing new.
    const a2 = fakeTab(12)
    walls.setControlled('work', a2.tab, true)
    walls.setControlled('work', a2.tab, true)
    expect(vault.pushed.at(-1)).toEqual([11, 12])
    expect(vault.pushed).toHaveLength(3)
    walls.setControlled('work', a.tab, false)
    walls.setControlled('work', a2.tab, false)
    expect(vault.pushed.at(-1)).toEqual([])
    expect(vault.ask()).toEqual([])
  })

  it('answers a worker started later, and a page of the extension synchronously', () => {
    const { walls, frame } = setup()
    const work = fakeSession()
    walls.prepare('work', work.session as never)
    walls.setControlled('work', fakeTab(11).tab, true)
    const vault = fakeWorker(`chrome-extension://${VAULT}/`)
    work.run(7, vault.worker)
    expect(vault.pushed).toEqual([[11]])
    expect(vault.ask()).toEqual([11])
    expect(frame(work.session, `chrome-extension://${VAULT}/menu.html`)).toEqual([11])
    // Another session's frame: not this identity's to answer.
    expect(frame(fakeSession().session, `chrome-extension://${VAULT}/menu.html`)).toBeNull()
    // A worker that stopped is no longer told.
    work.stop(7)
    walls.setControlled('work', fakeTab(12).tab, true)
    expect(vault.pushed).toEqual([[11]])
  })

  it('drops the walls of an extension agents can use at once, and puts them back when the switch goes off', () => {
    const { walls, frame, markers, change } = setup()
    const work = fakeSession()
    const vault = fakeWorker(`chrome-extension://${VAULT}/`)
    const dark = fakeWorker(`chrome-extension://${DARK}/`)
    work.run(1, vault.worker, false)
    work.run(2, dark.worker, false)
    walls.prepare('work', work.session as never)
    walls.setControlled('work', fakeTab(11).tab, true)
    expect(markers.map((m) => [m.marking.attribute, m.ids, m.watching])).toEqual([['data-renshi-ext-hidden', [[VAULT, DARK].sort()], true]])
    change({ work: [extension(VAULT, { agents: true }), extension(DARK)] })
    expect(vault.pushed.at(-1)).toEqual([])
    expect(dark.pushed.at(-1)).toEqual([11])
    expect(frame(work.session, `chrome-extension://${VAULT}/popup.html`)).toEqual([])
    expect(markers[0].ids.at(-1)).toEqual([DARK])
    change({ work: [extension(VAULT), extension(DARK)] })
    expect(vault.pushed.at(-1)).toEqual([11])
    expect(markers[0].ids.at(-1)).toEqual([VAULT, DARK].sort())
  })

  it('leaves the other browsers of the identity and other identities alone', () => {
    const { walls, frame } = setup({ work: [extension(VAULT)], home: [extension(VAULT)] })
    const work = fakeSession()
    const home = fakeSession()
    const atWork = fakeWorker(`chrome-extension://${VAULT}/`)
    const atHome = fakeWorker(`chrome-extension://${VAULT}/`)
    work.run(1, atWork.worker, false)
    home.run(1, atHome.worker, false)
    walls.prepare('work', work.session as never)
    walls.prepare('home', home.session as never)
    walls.setControlled('work', fakeTab(11).tab, true)
    // Tab 12, browser B on the same identity, never controlled: never named.
    expect(atWork.ask()).toEqual([11])
    expect(atHome.ask()).toEqual([])
    expect(frame(home.session, `chrome-extension://${VAULT}/menu.html`)).toEqual([])
  })

  it('walls an extension loaded that settings do not know, and puts no DOM wall up with nothing to hide', () => {
    const { walls, markers } = setup({ work: [] })
    const work = fakeSession()
    walls.prepare('work', work.session as never)
    const tab = fakeTab(11)
    walls.setControlled('work', tab.tab, true)
    expect(markers).toEqual([])
    const loaded = fakeSession([DARK])
    const { walls: other, markers: theirs } = setup({ work: [] })
    other.prepare('work', loaded.session as never)
    other.setControlled('work', fakeTab(11).tab, true)
    expect(theirs.map((m) => m.ids[0])).toEqual([[DARK]])
  })

  it('takes the DOM wall down when taken back, and forgets a tab that closed', () => {
    const { walls, markers } = setup()
    const work = fakeSession()
    const vault = fakeWorker(`chrome-extension://${VAULT}/`)
    work.run(1, vault.worker, false)
    walls.prepare('work', work.session as never)
    const a = fakeTab(11)
    walls.setControlled('work', a.tab, true)
    walls.setControlled('work', a.tab, false)
    walls.setControlled('work', a.tab, true)
    expect(a.ends).toHaveLength(1)
    expect(markers.map((m) => m.closed)).toEqual([true, false])
    a.end()
    expect(markers[1].closed).toBe(true)
    expect(vault.pushed.at(-1)).toEqual([])
    expect(walls.snapshot()).toEqual([{ identity: 'work', prepared: true, controlled: [], walled: [VAULT, DARK], markers: 0, workers: [{ extensionId: VAULT, told: [] }] }])
  })

  it("refuses an extension's page in a sub-frame only where the walls' preload would not run in it", () => {
    const page = `chrome-extension://${VAULT}/attack-frame.html`
    // A library popup or another window (no sub-frame preloads): refused, whatever its parent.
    expect(refusesExtensionSubFrame(false, page, false)).toBe(true)
    expect(refusesExtensionSubFrame(false, page, undefined)).toBe(true)
    expect(refusesExtensionSubFrame(false, page.toUpperCase(), undefined)).toBe(true)
    // An identity tab (`nodeIntegrationInSubFrames`): the preload wraps it, so it loads.
    expect(refusesExtensionSubFrame(false, page, true)).toBe(false)
    // A page's own main frame, and sites in sub-frames: none of this.
    expect(refusesExtensionSubFrame(true, page, false)).toBe(false)
    expect(refusesExtensionSubFrame(false, 'https://pay.test/', false)).toBe(false)
  })

  it('follows a tab controlled before its identity was prepared', () => {
    const { walls } = setup()
    walls.setControlled('work', fakeTab(11).tab, true)
    const work = fakeSession()
    const vault = fakeWorker(`chrome-extension://${VAULT}/`)
    work.run(1, vault.worker, false)
    walls.prepare('work', work.session as never)
    expect(vault.pushed).toEqual([[11]])
  })
})

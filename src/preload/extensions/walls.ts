/**
 * Preload of extensions' service workers and `chrome-extension://` pages on identity partitions (registered by
 * features/browsers/main/extensions/walls.ts, built as `out/preload/extension-walls.cjs`): the `messages` wall
 * (`walls-world.ts`, docs/architecture/browser-extensions-plan.md task C). In the extension's own world, before its
 * code runs, an extension without agent access stops hearing from and reaching the tabs of a browser a chat controls.
 * Sub-frames too (an inline menu in a page, a frame of the extension's own page): Electron runs this in one only where
 * `nodeIntegrationInSubFrames` is set (identity tabs); main refuses an extension sub-frame anywhere else.
 *
 * Which tabs: main says, for this extension. A worker is told on every change (`push`) and asks at its start (`ask`);
 * until the first answer its listeners and calls about a tab wait (a worker woken by a walled tab's message never
 * hears it). A frame asks synchronously each time (main has no object to push to it). No answer: every tab is walled
 * (fail closed) while it keeps asking.
 */
import { contextBridge, ipcRenderer } from 'electron'
import { WALL_CHANNELS, wallChromeApis, type WallBridge } from './walls-world'

const inWorker = process.type === 'service-worker'
const inExtension = typeof location === 'undefined' || location.protocol === 'chrome-extension:'

/** A worker's state: the walled tabs main told it, or not yet known (`null`), or main never answered (`'all'`). */
function workerBridge(): WallBridge {
  let ids: Set<number> | 'all' | null = null
  const waiting: (() => void)[] = []
  const known = (next: Set<number> | 'all') => {
    ids = next
    for (const resolve of waiting.splice(0)) resolve()
  }
  ipcRenderer.on(WALL_CHANNELS.push, (_event, list: number[]) => known(new Set(list)))
  let tries = 0
  const ask = () => {
    ipcRenderer.invoke(WALL_CHANNELS.ask).then(
      (list: number[]) => {
        // A push may have come meanwhile: it is newer.
        if (ids === null || ids === 'all') known(new Set(list))
      },
      () => {
        if (++tries === 20) known('all')
        setTimeout(ask, tries < 20 ? 250 : 2000)
      }
    )
  }
  ask()
  return {
    blocked: (tabId) => (ids === null ? undefined : ids === 'all' || ids.has(tabId)),
    known: () => (ids === null ? new Promise<void>((resolve) => waiting.push(resolve)) : Promise.resolve())
  }
}

/** A page's: asked each time, synchronously. */
function frameBridge(): WallBridge {
  return {
    blocked: (tabId) => {
      try {
        const list = ipcRenderer.sendSync(WALL_CHANNELS.askSync) as unknown
        return !Array.isArray(list) || list.includes(tabId)
      } catch {
        return true
      }
    },
    known: () => Promise.resolve()
  }
}

if (inExtension) {
  try {
    contextBridge.executeInMainWorld({ func: wallChromeApis, args: [inWorker ? workerBridge() : frameBridge()] })
  } catch (error) {
    console.error('[renshi wall] not set up', error)
  }
}

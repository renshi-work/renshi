import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, session, webContents, type Session, type WebContents } from 'electron'
import { installChromeWebStore } from 'electron-chrome-web-store'
import type { InstallerElectron } from './install'
import { STORE_CHANNELS, type InstallChromeWebStore, type StoreIpcHandler } from './store'

/** Whether the library's handlers went through the guard: it registers them on its first set-up only. */
let guarded = false
/** Set-ups running: `ipcMain.handle` is wrapped while one is. */
let running = 0
let realHandle: typeof ipcMain.handle | null = null

/** A channel of the library's (its own names), never another part of the app's. */
const libraryChannel = (channel: string) => channel.startsWith('chromeWebstore.') || channel.startsWith('chrome.')

/**
 * The library's `installChromeWebStore` with every `ipcMain.handle` it makes for its channels replaced by `guard`'s
 * handler, while the call runs (0.13.0 registers them before its first await: `store.test.ts`). Nothing went through
 * on the first set-up: the library changed, so its channels are dropped and the store is off.
 */
const guardedInstall: InstallChromeWebStore = async (options, guard) => {
  if (running++ === 0) {
    const handle = (realHandle = ipcMain.handle)
    ipcMain.handle = (channel: string, listener: StoreIpcHandler) => {
      if (!libraryChannel(channel)) return handle.call(ipcMain, channel, listener)
      guarded = true
      return handle.call(ipcMain, channel, guard(channel, listener))
    }
  }
  try {
    await installChromeWebStore(options)
  } finally {
    if (--running === 0 && realHandle) {
      ipcMain.handle = realHandle
      realHandle = null
    }
  }
  if (!guarded) {
    for (const channel of STORE_CHANNELS) ipcMain.removeHandler(channel)
    throw new Error('electron-chrome-web-store registered its handlers out of reach: the store is off.')
  }
}

/** The partitions whose pages `watchPages` follows (by their session), and every tab made from now on. */
const watched = new WeakMap<Session, (wc: WebContents, url: string) => void>()
let watching = false

function watchContents(wc: WebContents) {
  const listener = watched.get(wc.session)
  if (!listener) return
  wc.on('did-navigate', (_event, url) => listener(wc, url))
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => isMainFrame && listener(wc, url))
}

/**
 * The installer's calls on Electron and electron-chrome-web-store (the folder's seam: `install.ts` takes them as
 * `InstallerElectron`, the tests give fakes). Loaded with the installer, so the store's library is ready before the
 * first browser opens and registers its preload at once.
 */
export function installerElectron(): InstallerElectron {
  return {
    packaged: app.isPackaged,
    installChromeWebStore: guardedInstall,
    session: (partition) => session.fromPartition(partition),
    contentsOf: (frame) => webContents.fromFrame(frame) ?? null,
    async confirm(_wc, { title, body, button }) {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.getParentWindow())
      const options = { type: 'warning' as const, message: title, detail: body, buttons: [button, 'Cancel'], defaultId: 1, cancelId: 1 }
      const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
      return response === 0
    },
    watchPages(partition, listener) {
      const ses = session.fromPartition(partition)
      if (watched.has(ses)) return
      watched.set(ses, listener)
      if (!watching) {
        watching = true
        app.on('web-contents-created', (_event, wc) => watchContents(wc))
      }
      for (const wc of webContents.getAllWebContents()) if (wc.session === ses) watchContents(wc)
    },
    async clearExtensionData(partition, id) {
      const ses = session.fromPartition(partition)
      // Its origin's storage (IndexedDB, local storage, caches, its service worker's registration)…
      await ses.clearStorageData({ origin: `chrome-extension://${id}` }).catch(() => {})
      // …and `chrome.storage`, which clearStorageData leaves: leveldb folders of the partition, one per extension. A
      // folder still held after the retries (Windows) throws: the installer says so and keeps the record.
      const root = ses.storagePath
      if (!root) return
      for (const kind of ['Local Extension Settings', 'Sync Extension Settings', 'Managed Extension Settings'])
        await rm(join(root, kind, id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

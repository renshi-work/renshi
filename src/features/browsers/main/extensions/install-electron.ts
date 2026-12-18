import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { session, webContents } from 'electron'
import { installChromeWebStore } from 'electron-chrome-web-store'
import type { InstallerElectron } from './install'

/**
 * The installer's calls on Electron and electron-chrome-web-store (the folder's seam: `install.ts` takes them as
 * `InstallerElectron`, the tests give fakes). Loaded with the installer, so the store's library is ready before the
 * first browser opens and registers its preload at once.
 */
export function installerElectron(): InstallerElectron {
  return {
    installChromeWebStore: (options) => installChromeWebStore(options),
    session: (partition) => session.fromPartition(partition),
    contentsOf: (frame) => webContents.fromFrame(frame) ?? null,
    async clearExtensionData(partition, id) {
      const ses = session.fromPartition(partition)
      // Its origin's storage (IndexedDB, local storage, caches, its service worker's registration)…
      await ses.clearStorageData({ origin: `chrome-extension://${id}` }).catch(() => {})
      // …and `chrome.storage`, which clearStorageData leaves: leveldb folders of the partition, one per extension.
      const root = ses.storagePath
      if (!root) return
      for (const kind of ['Local Extension Settings', 'Sync Extension Settings', 'Managed Extension Settings'])
        await rm(join(root, kind, id), { recursive: true, force: true }).catch(() => {})
    }
  }
}

// CommonJS: its named exports are getters Node's ESM loader cannot see.
import electronUpdater from 'electron-updater'
import type { UpdateSource } from './updater'

/** The release feed through electron-updater: downloads what it finds and installs it on quit. */
export function electronUpdateSource(): UpdateSource {
  const { autoUpdater } = electronUpdater
  return {
    start(on) {
      autoUpdater.autoDownload = true
      autoUpdater.autoInstallOnAppQuit = true
      autoUpdater.on('checking-for-update', () => on.checking())
      autoUpdater.on('update-available', (info) => on.available(info.version))
      autoUpdater.on('update-not-available', () => on.notAvailable())
      autoUpdater.on('update-downloaded', (info) => on.downloaded(info.version))
      autoUpdater.on('error', (error) => on.error(error.message))
    },
    check: () => autoUpdater.checkForUpdates(),
    quitAndInstall: () => autoUpdater.quitAndInstall()
  }
}

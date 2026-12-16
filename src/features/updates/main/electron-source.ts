import { app } from 'electron'
// CommonJS: its named exports are getters Node's ESM loader cannot see.
import electronUpdater from 'electron-updater'
import { AT_LOGIN } from '../../../main/shell/login-item'
import { installDeb } from './deb'
import type { UpdateSource } from './updater'

/**
 * The release feed through electron-updater: downloads what it finds and installs it on quit. A .deb it only downloads:
 * installing one needs the user's password, so it waits for "Update" (`installFirst`), never for a quit.
 */
export function electronUpdateSource({ deb }: { deb: boolean }): UpdateSource {
  const { autoUpdater } = electronUpdater
  /** The downloaded .deb, and whether it is installed already (the user stayed in the old version since). */
  let file: string | undefined
  let installed = false
  return {
    start(on) {
      autoUpdater.autoDownload = true
      autoUpdater.autoInstallOnAppQuit = !deb
      autoUpdater.on('checking-for-update', () => on.checking())
      autoUpdater.on('update-available', (info) => on.available(info.version))
      autoUpdater.on('update-not-available', () => on.notAvailable())
      autoUpdater.on('update-downloaded', (info) => {
        file = info.downloadedFile
        on.downloaded(info.version)
      })
      autoUpdater.on('error', (error) => on.error(error.message))
    },
    check: () => autoUpdater.checkForUpdates(),
    ...(deb && {
      async installFirst() {
        installed ||= file !== undefined && (await installDeb(file))
        return installed
      }
    }),
    quitAndInstall() {
      if (!deb) return autoUpdater.quitAndInstall()
      // Opened at login or not: the window comes back.
      app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== AT_LOGIN) })
      app.quit()
    }
  }
}

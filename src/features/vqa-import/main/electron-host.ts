import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { hasKeychainItem, isMac, isWindows, keychainPassword, writeJsonAtomic } from '../../../main/platform'
import { demoHost, isDemoScenario } from './demo'
import { VQA_KEYCHAIN, type VqaImportHost } from './import'
import { findOldApp } from './old-app'

/** The app's name before the rename. */
const OLD_NAME = 'vQA'

/**
 * Starts vQA's NSIS uninstaller silently and lets it run on its own (it carries on from a copy of itself): true once it
 * started, so the screen never waits for it.
 */
function runUninstaller(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(path, ['/S'], { windowsHide: true, detached: true, stdio: 'ignore' })
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
      child.once('error', () => resolve(false))
    } catch {
      resolve(false)
    }
  })
}

/**
 * The real host on this computer: the keychain through `security` (macOS), the old app on disk, the shown mark in the
 * data folder (`renshi-first-launch.json`). Unpackaged, `RENSHI_FIRST_LAUNCH_DEMO` swaps in a pretend one (./demo.ts).
 */
export function vqaImportHost(
  given: Pick<VqaImportHost, 'stores' | 'inUse' | 'onInUseChange' | 'agentName' | 'holderName' | 'changed' | 'track'>
): VqaImportHost {
  const system = isMac ? 'mac' : isWindows ? 'windows' : 'linux'
  const data = app.getPath('userData')
  const marker = join(data, 'renshi-first-launch.json')
  const places = { home: homedir(), localAppData: process.env.LOCALAPPDATA, exe: app.getPath('exe') }
  const files = {
    exists: existsSync,
    list(dir: string) {
      try {
        return readdirSync(dir)
      } catch {
        return []
      }
    },
    read(path: string) {
      try {
        return readFileSync(path, 'utf8')
      } catch {
        return undefined
      }
    }
  }
  const oldApp = () => findOldApp(system, places, files)
  const host: VqaImportHost = {
    ...given,
    system,
    eligible: app.getName() !== OLD_NAME && data === join(app.getPath('appData'), app.getName()),
    shown: { read: () => existsSync(marker), write: () => writeJsonAtomic(marker, { shownAt: new Date().toISOString() }) },
    hasOldKeychainItem: () => hasKeychainItem(VQA_KEYCHAIN.service, VQA_KEYCHAIN.account),
    oldKeychainPassword: () => keychainPassword(VQA_KEYCHAIN.service, VQA_KEYCHAIN.account),
    hasOldApp: () => !!oldApp(),
    async removeOldApp() {
      const found = oldApp()
      if (!found) return false
      if (found.kind === 'uninstaller') return runUninstaller(found.path)
      await shell.trashItem(found.path)
      return true
    }
  }
  const demo = app.isPackaged ? undefined : process.env.RENSHI_FIRST_LAUNCH_DEMO
  return isDemoScenario(demo) ? demoHost(demo, host) : host
}

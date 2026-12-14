import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, dialog } from 'electron'
import { LEGACY_NAMES } from '../../shared/core/legacy-names'
import { runLegacyMoves } from './legacy-folders'
import { claimSingleInstance, openLaunch } from './single-instance'
import { isMac } from '../platform'

/**
 * The app had other names before Renshi, and Electron names the data folder after the app. On the first launch under
 * the new name the most recent earlier folder holding app data moves over (`legacy-folders.ts`), so sessions,
 * projects, settings and browser sign-ins stay; then the browser identities' partitions and the user's apps folder
 * take the new name. Imported first in index.ts, so it runs before our own code touches userData (the stores,
 * Sentry's init, Chromium's profile at ready).
 *
 * Only the default data folder moves anything outside itself: never one given with --user-data-dir (`pnpm smoke`,
 * tests), which once moved the user's real apps folder (`runLegacyMoves`, its tests).
 */
const { legacyAppOpen, primary } = openLaunch({
  moveLegacyFolders: () => runLegacyMoves({
    appData: app.getPath('appData'),
    userData: app.getPath('userData'),
    sessionData: app.getPath('sessionData'),
    defaultUserData: join(app.getPath('appData'), app.getName()),
    home: homedir(),
    // The apps folder's override, under either name (development only).
    appsOverridden: Boolean(process.env.RENSHI_APPS_DIR || process.env[`${LEGACY_NAMES.envPrefix}APPS_DIR`])
  }),
  // After the moves: Chromium's lock lives in the data folder a move clears (`single-instance.ts` `openLaunch`).
  claim: () => claimSingleInstance({ mac: isMac, requestLock: () => app.requestSingleInstanceLock(), exit: () => app.exit(0) })
})

/**
 * Whether this process goes on: a second launch on Windows or Linux has exited (`single-instance.ts`), so `index.ts`
 * starts no telemetry and stops at `ready`, with no store, report or window.
 */
export const primaryInstance = primary

/** The earlier app still had its data folder open at launch: nothing moved, and Renshi must not start on an empty one. */
export const launchBlocked = () => legacyAppOpen

/**
 * At `ready`, before the window or any data: while the earlier app is open, says so and quits. Returns whether it
 * did, so the caller stops there.
 */
export function quitIfLegacyAppOpen(): boolean {
  if (!legacyAppOpen) return false
  const name = LEGACY_NAMES.dataFolders[0]
  dialog.showMessageBoxSync({ type: 'warning', title: `Quit ${name} first`, message: `Quit ${name} first`, detail: `${name} is still open. Quit it, then open Renshi again.`, buttons: ['OK'] })
  app.exit(0)
  return true
}

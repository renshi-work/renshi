/**
 * Windows and Linux start a second process on a second launch (macOS reuses the running app). The second one exits
 * before startup: no telemetry, no stores, no window. A window it opened would be closed by its quit while the page
 * loads, the `ERR_FAILED (-2)` crash report of DUC-1529.
 *
 * Returns whether this process is the one that goes on; a second instance has already been told to exit.
 */
export function claimSingleInstance(options: { mac: boolean; requestLock: () => boolean; exit: () => void }): boolean {
  if (options.mac) return true
  if (options.requestLock()) return true
  options.exit()
  return false
}

/**
 * The first steps of a launch, in their order: the earlier names' folders move, then the single-instance lock is taken.
 * Chromium keeps that lock in the data folder (`lockfile` on Windows, `Singleton*` on Linux), which a move clears and
 * replaces: taken first, it would block the move on Windows and be deleted on Linux. A second instance's moves are
 * no-ops (the running one's folder already holds data, or the earlier app is open).
 */
export function openLaunch<T extends object>(steps: { moveLegacyFolders: () => T; claim: () => boolean }): T & { primary: boolean } {
  const moved = steps.moveLegacyFolders()
  return { ...moved, primary: steps.claim() }
}

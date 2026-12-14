/**
 * Windows and Linux start a second process on a second launch (macOS reuses the running app). The second one must stop
 * before anything else runs: no folder moves, no telemetry, no stores, no window. A window it opened would be closed by
 * its quit while the page loads, the `ERR_FAILED (-2)` crash report of DUC-1529.
 *
 * Returns whether this process is the one that goes on; a second instance has already been told to exit.
 */
export function claimSingleInstance(options: { mac: boolean; requestLock: () => boolean; exit: () => void }): boolean {
  if (options.mac) return true
  if (options.requestLock()) return true
  options.exit()
  return false
}

import type { ExtensionWalls } from './walls'

/**
 * The walls' matrix check (`scripts/try-examples/browser-extensions-walls.cjs`) in the built app, only when launched
 * from the repository (`electron .`, never a packaged build) with `RENSHI_TRY_WALLS` set: `globalThis.__renshiTryWalls`
 * gives the check what the walls hold (`snapshot`). Fake Vault is added through the contract (Load unpacked), as the
 * user would. Nothing here runs otherwise.
 */
export function exposeWallsForTry(walls: ExtensionWalls) {
  if (!process.defaultApp || !process.env.RENSHI_TRY_WALLS) return
  ;(globalThis as { __renshiTryWalls?: unknown }).__renshiTryWalls = { snapshot: () => walls.snapshot() }
}

import type { ExtensionsHost } from './types'
import type { ExtensionWalls } from './walls'

/**
 * The walls' matrix check (`scripts/try-examples/browser-extensions-walls.cjs`) in the built app, only when launched
 * from the repository (`electron .`, never a packaged build) with `RENSHI_TRY_WALLS` set: `globalThis.__renshiTryWalls`
 * gives the check what the walls hold (`snapshot`) and, until task A's runtime loads extensions from settings, a
 * stand-in for it and the installer (`load`: the walls, electron-chrome-extensions and one unpacked folder on an
 * identity, its record saved; `addTabs`: its browsers' tabs told to the library). Nothing here runs otherwise.
 */
export function exposeWallsForTry(walls: ExtensionWalls, host: ExtensionsHost) {
  if (!process.defaultApp || !process.env.RENSHI_TRY_WALLS) return
  const libraries = new Map<string, { addTab(wc: unknown, win: unknown): void; selectTab(wc: unknown): void }>()
  const tracked = new Set<number>()
  ;(globalThis as { __renshiTryWalls?: unknown }).__renshiTryWalls = {
    snapshot: () => walls.snapshot(),
    async load(identity: string, folder: string) {
      const { session } = await import('electron')
      const ses = session.fromPartition(`persist:renshi-identity-${identity}`)
      walls.prepare(identity, ses)
      if (!libraries.has(identity)) {
        const { ElectronChromeExtensions } = await import('electron-chrome-extensions')
        const library = new ElectronChromeExtensions({
          session: ses,
          createTab: async () => {
            throw new Error('No new tab in the walls check.')
          },
          requestPermissions: async () => false
        })
        libraries.set(identity, library as never)
      }
      const extension = await ses.extensions.loadExtension(folder)
      // Its record, as the installer saves it (agents can't use it until the user says so: `extension.set`).
      host.apply({
        type: 'extension.save',
        identity,
        extension: { id: extension.id, name: extension.name, version: extension.version, source: { kind: 'unpacked', path: folder }, addedAt: Date.now(), granted: [] }
      })
      return { id: extension.id, name: extension.name }
    },
    /** Tells the library the identity's tabs (those of the app's window), `active` the selected one. */
    async addTabs(identity: string, active?: number) {
      const { BrowserWindow, session, webContents } = await import('electron')
      const library = libraries.get(identity)
      const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow() && w.isVisible())
      if (!library || !win) return []
      const ses = session.fromPartition(`persist:renshi-identity-${identity}`)
      const ids: number[] = []
      for (const wc of webContents.getAllWebContents()) {
        // The identity's pages: not an extension's own (its popup, the check's attack page).
        if (wc.session !== ses || /^chrome-extension:/.test(wc.getURL()) || wc.getType() === 'backgroundPage') continue
        if (!tracked.has(wc.id)) {
          tracked.add(wc.id)
          library.addTab(wc, win)
        }
        ids.push(wc.id)
      }
      const selected = webContents.fromId(active ?? -1)
      if (selected) library.selectTab(selected)
      return ids
    }
  }
}

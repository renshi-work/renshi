import type { BrowserSettings } from '../identities/types'
import { ExtensionInstaller } from './install'
import type { ExtensionParts } from './parts'
import { ExtensionRuntime } from './runtime'
import type { ExtensionsHost, ExtensionsOwner, TabExtensions } from './types'
import { ExtensionWalls } from './walls'

export type { ExtensionSettingsAction, ExtensionsHost, ExtensionsOwner, TabExtensions } from './types'
export { browserExtensionsHandlers, type BrowserExtensionsHandlersDeps } from './handlers'

/**
 * Chrome extensions in identity browsers, app-wide (one per window: `WindowBrowsers.extensions`). Its parts are the
 * runtime (`runtime.ts`), the installer (`install.ts`) and the walls (`walls.ts`); `CLAUDE.md` of this folder.
 */
export class BrowserExtensions implements ExtensionParts {
  readonly runtime: ExtensionRuntime
  readonly installer: ExtensionInstaller
  readonly walls: ExtensionWalls

  constructor(readonly host: ExtensionsHost) {
    this.runtime = new ExtensionRuntime(host, this)
    this.installer = new ExtensionInstaller(host, this)
    this.walls = new ExtensionWalls(host, this)
  }

  /** What a browser on the identity tells its extensions, its tabs opening (`WorkspaceBrowserHost.extensions`). */
  forTabs(identity: string, owner: ExtensionsOwner): TabExtensions {
    return {
      ready: this.runtime.prepare(identity, owner),
      tabOpened: (wc, select) => this.runtime.tabOpened(identity, wc, select, owner),
      tabSelected: (wc) => this.runtime.tabSelected(identity, wc, owner),
      controlled: (wc, on) => {
        this.installer.tabControlled(wc, on)
        this.walls.setControlled(identity, wc, on)
      },
      state: (active, controlled) => this.runtime.state(identity, active, controlled),
      menuItems: (wc, params, controlled) => this.runtime.menuItems(identity, wc, params, controlled),
      onChange: (listener) => this.runtime.onChange(identity, listener)
    }
  }

  /** A Private browser's tabs are made: on a store extension's page they say a Private browser has none (6b). */
  forPrivate(partition: string) {
    this.installer.watchPrivateStore(partition)
  }

  /** The settings changed: extensions load or unload, the walls and the toolbars follow. */
  settingsChanged(settings: BrowserSettings) {
    this.runtime.settingsChanged(settings)
    this.walls.settingsChanged(settings)
  }

  /** Identities were deleted: their extensions' files go. */
  identitiesGone(ids: string[]) {
    this.installer.identitiesGone(ids)
  }
}

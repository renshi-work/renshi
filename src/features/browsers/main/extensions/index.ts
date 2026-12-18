import type { BrowserId } from '../../../../shared/core/ids'
import type { BrowserSettings } from '../identities/types'
import { ExtensionInstaller } from './install'
import type { ExtensionParts } from './parts'
import { ExtensionRuntime } from './runtime'
import type { ExtensionsHost, ExtensionsOwner, TabExtensions } from './types'
import { ExtensionWalls } from './walls'

export type { ExtensionSettingsAction, ExtensionsHost, ExtensionsOwner, TabExtensions } from './types'
export { browserExtensionsHandlers, type BrowserExtensionsHandlersDeps } from './handlers'

/**
 * Chrome extensions in identity browsers, one for the app's life (`WindowBrowsers.extensions` of each window): the
 * partitions, what is loaded in them and the library on each outlive a window, so a window opened again (macOS) uses
 * the same. Its parts are the runtime (`runtime.ts`), the installer (`install.ts`) and the walls (`walls.ts`);
 * `CLAUDE.md` of this folder.
 */
export class BrowserExtensions implements ExtensionParts {
  readonly runtime: ExtensionRuntime
  readonly installer: ExtensionInstaller
  readonly walls: ExtensionWalls
  /** The identities when the settings were last followed (to tell which were deleted, a window open or not). */
  private known: Set<string>

  constructor(readonly host: ExtensionsHost) {
    this.runtime = new ExtensionRuntime(host, this)
    this.installer = new ExtensionInstaller(host, this)
    this.walls = new ExtensionWalls(host, this)
    this.known = new Set(host.settings().browserIdentities.map((i) => i.id))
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

  /**
   * The settings changed (or a window opened, after changes made while none was): extensions load or unload, the walls
   * and the toolbars follow; a deleted identity's extensions' files go.
   */
  settingsChanged(settings: BrowserSettings) {
    const now = new Set(settings.browserIdentities.map((i) => i.id))
    const gone = [...this.known].filter((id) => !now.has(id))
    this.known = now
    this.runtime.settingsChanged(settings)
    this.walls.settingsChanged(settings)
    if (gone.length) this.installer.identitiesGone(gone)
  }

  /** A browser closed: the store's "Add to Chrome" it still asks about is refused (nobody will see the question now). */
  browserClosed(browserId: BrowserId) {
    for (const { browserId: of, prepared } of this.installer.consents()) if (of === browserId) void this.installer.cancel(prepared.token).catch(() => {})
  }

  /** The window closed (the app goes on, macOS): its popup goes with it; the extensions stay loaded for the next. */
  windowClosed() {
    this.runtime.closePopup()
  }
}

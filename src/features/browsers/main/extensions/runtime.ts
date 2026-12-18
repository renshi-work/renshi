import type { Session, WebContents } from 'electron'
import type { Rect } from '../../../../shared/core/workspace'
import { hiddenFromAgents, type BrowserExtensionsState, type ExtensionId } from '../../shared'
import type { BrowserSettings } from '../identities/types'
import type { ExtensionParts } from './parts'
import type { ExtensionsHost, ExtensionsOwner } from './types'

/**
 * Wave 1, task A (docs/architecture/browser-extensions-plan.md): the identities' extensions at run time. Loads an
 * identity's extensions into its partition when its first browser of the launch opens (Electron forgets them at
 * every launch), with electron-chrome-extensions for `chrome.action`, `tabs`, `windows`… and the action popup (a native
 * window under its icon); follows the settings (off, removed, added, updated); tells the library about tabs; gives
 * the toolbar its state. Until it is built: nothing loads, and the toolbar shows the records of settings.
 */
export class ExtensionRuntime {
  private listeners = new Map<string, Set<() => void>>()

  constructor(
    private host: ExtensionsHost,
    private parts: ExtensionParts
  ) {}

  /**
   * The identity's browser `owner` opens tabs: loads its extensions once per launch (the walls and the store first,
   * `parts.walls.prepare`, `parts.installer.setUpStore`). Null when there is nothing to wait for.
   */
  prepare(identity: string, owner: ExtensionsOwner): Promise<void> | null {
    void identity
    void owner
    void this.parts
    return null
  }

  /** The identity's Electron session once `prepare` ran, else null. */
  session(identity: string): Session | null {
    void identity
    return null
  }

  tabOpened(identity: string, wc: WebContents, select: () => void) {
    void identity
    void wc
    void select
  }

  tabSelected(identity: string, wc: WebContents) {
    void identity
    void wc
  }

  /** What a browser's toolbar shows for its active tab. */
  state(identity: string, active: WebContents | null, controlled: boolean): BrowserExtensionsState {
    void active
    const extensions = this.host.settings().browserIdentities.find((i) => i.id === identity)?.extensions ?? []
    return {
      items: extensions.map((e) => ({
        id: e.id,
        name: e.name,
        pinned: !!e.pinned,
        off: !!e.off,
        hidden: hiddenFromAgents(e, controlled),
        popup: false,
        options: false
      })),
      ...(controlled && { controlled: true })
    }
  }

  /** `listener` hears every change of the identity's toolbar state. */
  onChange(identity: string, listener: () => void): () => void {
    let set = this.listeners.get(identity)
    if (!set) this.listeners.set(identity, (set = new Set()))
    set.add(listener)
    return () => set.delete(listener)
  }

  /** Every browser on the identity sends its state again. */
  protected changed(identity: string) {
    for (const listener of this.listeners.get(identity) ?? []) listener()
  }

  /** The settings changed: extensions turned off, on, added or removed load or unload; the toolbars follow. */
  settingsChanged(settings: BrowserSettings) {
    for (const identity of settings.browserIdentities) this.changed(identity.id)
  }

  /** Loads (or reloads) one extension of the identity from its files, when the identity's partition is prepared. */
  async load(identity: string, id: ExtensionId): Promise<void> {
    void identity
    void id
  }

  /** Unloads one extension of the identity (turned off, removed, before an update). */
  unload(identity: string, id: ExtensionId) {
    void identity
    void id
  }

  /** Opens (or, open, closes) the extension's popup under `anchor` (CSS px of the window), for the tab `tab`. */
  async openPopup(identity: string, tab: WebContents, id: ExtensionId, anchor: Rect): Promise<void> {
    void identity
    void tab
    void id
    void anchor
    throw new Error('Extension popups are not built yet.')
  }

  closePopup() {}

  /** Its options page's address, or null when it has none. */
  optionsUrl(identity: string, id: ExtensionId): string | null {
    void identity
    void id
    return null
  }
}

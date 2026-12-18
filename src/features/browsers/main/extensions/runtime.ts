import type { BaseWindow, ContextMenuParams, MenuItem, Session, WebContents } from 'electron'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { isMac } from '../../../../main/platform'
import { errorMessage } from '../../../../shared/core/errors'
import type { Rect } from '../../../../shared/core/workspace'
import { hiddenFromAgents, identityPartition, type BrowserExtensionsState, type ExtensionId, type IdentityExtension } from '../../shared'
import type { BrowserSettings } from '../identities/types'
import { ActionState, contextMenuItems, currentWindow, guardAppWindow } from './action-state'
import { chromeExtensionsLibrary, partitionSession, pngDataUrl, windowZoom } from './electron'
import type { ExtensionParts } from './parts'
import { anchorInWindow, Popups, type PopupLike } from './popup'
import { extensionPreload } from './preloads'
import type { ExtensionsHost, ExtensionsOwner } from './types'

/** The ids of the namespace preload's registrations (after the library's `crx-mv3-preload` / `crx-mv2-preload`). */
export const NAMESPACE_PRELOAD_IDS = { 'service-worker': 'renshi-extension-namespace-worker', frame: 'renshi-extension-namespace-frame' } as const

/** One identity's extensions this launch: its partition's session, the library on it, what is loaded. */
interface IdentityRuntime {
  identity: string
  session: Session
  /** The identity's browsers that opened tabs, the one used last at the end. */
  owners: ExtensionsOwner[]
  /** Its browsers' tabs: given to the library (once it exists), each with its way to the front and its browser. */
  tabs: Map<WebContents, { select: () => void; owner: ExtensionsOwner }>
  /** The tab selected last in any of its browsers (the library's active tab once it exists). */
  active: WebContents | null
  /** electron-chrome-extensions on the session, made when the first extension loads (never for an identity with none). */
  library: ElectronChromeExtensions | null
  actions: ActionState | null
  /** What is loaded: the record's id → the folder it was loaded from. */
  loaded: Map<ExtensionId, string>
  /** What failed to load, from which folder (not tried again from the same one until asked). */
  failed: Map<ExtensionId, { path: string; message: string }>
  /** Loads and unloads, one at a time. */
  queue: Promise<void>
  ready: Promise<void> | null
  /** `host.openTab` is opening a tab for an extension: the tabs it opens, to give the library. */
  capture: WebContents[] | null
  /** The extensions the runtime itself is removing from the session (any other removal is the store page's). */
  removing: Set<ExtensionId>
  /** The identity was deleted: nothing loads any more, what is loaded unloads. */
  gone: boolean
  /** The app window the library was last given a tab in (a window opened again, macOS: the library's current one). */
  window: BaseWindow | null
  /** The extension whose `windows.create` runs now: the tabs it opens are its "window" (`windowTabs`). */
  creator: ExtensionId | null
  /** The tabs each extension's `windows.create` opened, the only ones its `windows.remove` closes. */
  windowTabs: Map<ExtensionId, WebContents[]>
}

/**
 * The browser whose tabs an extension opens (`chrome.tabs.create`, `windows.create`): the identity's browser used last
 * that is still open and that no chat controls. None: the caller opens one through `ExtensionsHost.openTab`.
 */
export function pickOwner(owners: readonly ExtensionsOwner[]): ExtensionsOwner | null {
  for (let i = owners.length - 1; i >= 0; i--) if (!owners[i].closed() && !owners[i].controlled()) return owners[i]
  return null
}

/**
 * Wave 1, task A (docs/architecture/browser-extensions-plan.md): the identities' extensions at run time. Loads an
 * identity's extensions into its partition when its first browser of the launch opens (Electron forgets them at every
 * launch), with electron-chrome-extensions for `chrome.action`, `tabs`, `windows`… and the action popup (a native
 * window under its icon); follows the settings (off, removed, added, updated); tells the library about tabs; gives the
 * toolbar its state.
 */
export class ExtensionRuntime {
  private listeners = new Map<string, Set<() => void>>()
  /** Icons read from the manifests (`identity/id/version` → data URL, null: none) for what has no action icon (off). */
  private icons = new Map<string, string | null>()
  private identities = new Map<string, IdentityRuntime>()
  readonly popups: Popups

  constructor(
    private host: ExtensionsHost,
    private parts: ExtensionParts,
    options: { fixedSizePopups?: boolean } = {}
  ) {
    this.popups = new Popups((identity) => this.changed(identity), { fixedSizeFallback: options.fixedSizePopups ?? isMac })
  }

  /**
   * The identity's browser `owner` opens tabs: once per launch, the walls and the store are set up on its partition
   * (`parts.walls.prepare`, `parts.installer.setUpStore`) and its extensions load, in the toolbar's order. Resolves once
   * they are loaded (never rejects: one that fails is told in `error`); null when the identity has none to load.
   */
  prepare(identity: string, owner: ExtensionsOwner): Promise<void> | null {
    const known = this.identities.get(identity)
    if (known) {
      this.used(known, owner)
      return known.ready
    }
    const partition = identityPartition(identity)
    const entry: IdentityRuntime = {
      identity,
      session: partitionSession(partition),
      owners: [owner],
      tabs: new Map(),
      active: null,
      library: null,
      actions: null,
      loaded: new Map(),
      failed: new Map(),
      queue: Promise.resolve(),
      ready: null,
      capture: null,
      removing: new Set(),
      gone: false,
      window: null,
      creator: null,
      windowTabs: new Map()
    }
    this.identities.set(identity, entry)
    // The store page's "Remove from Chrome" (`chrome.management.uninstall`) removes it from the session itself.
    entry.session.extensions.on?.('extension-unloaded', (_event, extension) => this.removedElsewhere(entry, extension.id))
    this.parts.walls.prepare(identity, entry.session)
    // The store registers its preload at once (its library is loaded with the installer); its promise ends after that.
    const store = Promise.resolve(this.parts.installer.setUpStore(identity, partition)).catch(() => {})
    entry.ready = this.parts.installer.loadable(identity).length ? store.then(() => this.sync(entry)) : null
    return entry.ready
  }

  /** The identity's Electron session once `prepare` ran, else null. */
  session(identity: string): Session | null {
    return this.identities.get(identity)?.session ?? null
  }

  /** Why the extension failed to load this launch (for Settings' `failed` status), else undefined. */
  error(identity: string, id: ExtensionId): string | undefined {
    return this.identities.get(identity)?.failed.get(id)?.message
  }

  /** The extension is loaded in the identity's partition now. */
  isLoaded(identity: string, id: ExtensionId): boolean {
    return !!this.identities.get(identity)?.loaded.has(id)
  }

  tabOpened(identity: string, wc: WebContents, select: () => void, owner: ExtensionsOwner) {
    const entry = this.identities.get(identity)
    if (!entry) return
    this.used(entry, owner)
    entry.tabs.set(wc, { select, owner })
    entry.capture?.push(wc)
    wc.once('destroyed', () => {
      entry.tabs.delete(wc)
      if (entry.active === wc) entry.active = null
      if (this.popups.open?.tab === wc) this.popups.close()
    })
    if (entry.library) this.giveTab(entry, entry.library, wc, owner.window)
  }

  tabSelected(identity: string, wc: WebContents, owner: ExtensionsOwner) {
    const entry = this.identities.get(identity)
    if (!entry || wc.isDestroyed()) return
    this.used(entry, owner)
    entry.active = wc
    if (entry.tabs.has(wc)) entry.library?.selectTab(wc)
  }

  /** What a browser's toolbar shows for its active tab. */
  state(identity: string, active: WebContents | null, controlled: boolean): BrowserExtensionsState {
    const entry = this.identities.get(identity)
    const tabId = active && !active.isDestroyed() ? active.id : null
    const popup = this.popups.open?.identity === identity ? this.popups.openOver(active) : undefined
    return {
      items: this.records(identity).map((e) => {
        const loaded = !!entry?.loaded.has(e.id)
        const action = loaded && entry?.actions ? entry.actions.view(e.id, tabId) : { popup: false }
        const icon = action.icon ?? this.manifestIcon(identity, e)
        return {
          id: e.id,
          name: e.name,
          ...(icon && { icon }),
          ...(action.badge && { badge: action.badge }),
          ...(action.title && { title: action.title }),
          pinned: !!e.pinned,
          off: !!e.off || !!e.pendingUpdate,
          hidden: hiddenFromAgents(e, controlled),
          popup: action.popup,
          options: loaded && !!entry && !!optionsPage(entry.session, e.id)
        }
      }),
      ...(controlled && { controlled: true }),
      ...(popup && { popup })
    }
  }

  /** The extensions' context menu items for a right-click in `wc`, none of one hidden in that browser. */
  menuItems(identity: string, wc: WebContents, params: ContextMenuParams, controlled: boolean): MenuItem[] {
    const library = this.identities.get(identity)?.library
    if (!library || wc.isDestroyed()) return []
    const hidden = new Set(
      this.records(identity)
        .filter((e) => hiddenFromAgents(e, controlled))
        .map((e) => e.id)
    )
    try {
      return contextMenuItems(library, wc, params, hidden)
    } catch {
      return []
    }
  }

  /** The icon its manifest names, read once per version (the toolbars hear when it is there); undefined meanwhile. */
  private manifestIcon(identity: string, e: IdentityExtension): string | undefined {
    const key = `${identity}/${e.id}/${e.version}`
    if (this.icons.has(key)) return this.icons.get(key) ?? undefined
    this.icons.set(key, null)
    void this.parts.installer.icon(identity, e.id).then(
      (icon) => {
        if (!icon) return
        this.icons.set(key, icon)
        this.changed(identity)
      },
      () => {}
    )
    return undefined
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

  /**
   * The settings changed: extensions turned off, removed or waiting for a review unload, ones turned on, added or
   * updated (another folder) load; a deleted identity's unload. The toolbars follow (pin and agents too).
   */
  settingsChanged(settings: BrowserSettings) {
    const now = new Set(settings.browserIdentities.map((i) => i.id))
    for (const entry of this.identities.values()) {
      if (now.has(entry.identity)) void this.sync(entry)
      else if (!entry.gone) {
        // A load running now stops after its extension (`sync`); what is loaded by then unloads after it.
        entry.gone = true
        entry.owners = []
        void this.enqueue(entry, () => {
          for (const id of [...entry.loaded.keys()]) this.unloadNow(entry, id)
        })
      }
    }
    for (const identity of now) this.changed(identity)
  }

  /**
   * Loads one extension of the identity from its files (`installer.loadable`), once its partition is prepared (else it
   * loads with the identity's first browser). Already loaded, or failed, from the same folder (the settings change that
   * saved it may have loaded it first): nothing, unless `again` (an unpacked one read again). One no longer loadable
   * (off, waiting for a review, removed) unloads. Rejects with why it failed.
   */
  async load(identity: string, id: ExtensionId, options: { again?: boolean } = {}): Promise<void> {
    const entry = this.identities.get(identity)
    if (!entry) return
    await this.enqueue(entry, async () => {
      const path = entry.gone ? undefined : this.parts.installer.loadable(identity).find((e) => e.id === id)?.path
      if (!path) return this.unloadNow(entry, id)
      if (!options.again && (entry.loaded.get(id) === path || entry.failed.get(id)?.path === path)) return
      await this.loadNow(entry, id, path)
    })
    const failed = entry.failed.get(id)
    if (failed) throw new Error(failed.message)
  }

  /** Unloads one extension of the identity (turned off, removed, before an update). */
  async unload(identity: string, id: ExtensionId): Promise<void> {
    const entry = this.identities.get(identity)
    if (entry) await this.enqueue(entry, () => this.unloadNow(entry, id))
  }

  /**
   * Opens the extension's popup under `anchor` (CSS px of the window) for the tab `tab`, closing any other; open there
   * already: closes it. An extension without a popup hears `action.onClicked` instead.
   */
  async openPopup(identity: string, tab: WebContents, id: ExtensionId, anchor: Rect): Promise<void> {
    // Pressing the icon of the popup open closes it, even when the press's blur closed it first (the library's).
    if (this.popups.isOpen(tab, id) || this.popups.closedJustNow(tab, id)) return this.popups.close()
    this.popups.close()
    const entry = this.identities.get(identity)
    const record = this.records(identity).find((e) => e.id === id)
    if (!record) throw new Error('This extension is not on the identity any more.')
    if (!entry?.library || !entry.loaded.has(id)) throw new Error(record.off ? `${record.name} is turned off.` : `${record.name} isn’t loaded.`)
    if (!entry.tabs.has(tab) || tab.isDestroyed()) throw new Error('That tab is closed.')
    const owner = entry.tabs.get(tab)!.owner
    const library = entry.library as unknown as { api: { browserAction: { activateClick(details: object): void } } }
    this.popups.opening(identity, tab, () =>
      library.api.browserAction.activateClick({
        extensionId: id,
        tabId: tab.id,
        anchorRect: anchorInWindow(anchor, windowZoom(owner.window)),
        alignment: 'bottom left'
      })
    )
  }

  /** Closes the popup open, if any (a Renshi menu or dialog opened, its browser hidden or off screen). */
  closePopup() {
    this.popups.close()
  }

  /** The tab the open popup belongs to (null: none, or one the extension opened itself). */
  popupTab(): WebContents | null {
    return this.popups.open?.tab ?? null
  }

  /** Its options page's address, or null when it has none (or is not loaded). */
  optionsUrl(identity: string, id: ExtensionId): string | null {
    const entry = this.identities.get(identity)
    if (!entry?.loaded.has(id)) return null
    const page = optionsPage(entry.session, id)
    return page ? `chrome-extension://${id}/${page.replace(/^\//, '')}` : null
  }

  // ---- inside ----------------------------------------------------------------------------------------------------

  private records(identity: string): IdentityExtension[] {
    return this.host.settings().browserIdentities.find((i) => i.id === identity)?.extensions ?? []
  }

  /** `owner` was used now: it goes last (the one extensions open tabs in). */
  private used(entry: IdentityRuntime, owner: ExtensionsOwner) {
    const at = entry.owners.indexOf(owner)
    if (at === entry.owners.length - 1 && at !== -1) return
    if (at !== -1) entry.owners.splice(at, 1)
    entry.owners = entry.owners.filter((o) => !o.closed())
    entry.owners.push(owner)
  }

  /** Runs `task` after the identity's loads and unloads before it; the queue survives its failure. */
  private enqueue(entry: IdentityRuntime, task: () => Promise<void> | void): Promise<void> {
    const run = entry.queue.then(task)
    entry.queue = run.catch(() => {})
    return entry.queue
  }

  /** Brings what is loaded in line with `installer.loadable`, in order; stops once the identity is deleted. */
  private sync(entry: IdentityRuntime): Promise<void> {
    return this.enqueue(entry, async () => {
      if (entry.gone) return
      const wanted = this.parts.installer.loadable(entry.identity)
      const paths = new Map(wanted.map((e) => [e.id, e.path]))
      for (const [id, path] of [...entry.loaded]) if (paths.get(id) !== path) this.unloadNow(entry, id)
      for (const [id, failed] of [...entry.failed]) if (paths.get(id) !== failed.path) entry.failed.delete(id)
      for (const { id, path } of wanted) {
        // Each load takes a while: the settings may have changed meanwhile (the identity deleted, this one removed).
        if (entry.gone || !this.parts.installer.loadable(entry.identity).some((e) => e.id === id && e.path === path)) continue
        if (entry.loaded.has(id) || entry.failed.get(id)?.path === path) continue
        await this.loadNow(entry, id, path)
      }
    })
  }

  private async loadNow(entry: IdentityRuntime, id: ExtensionId, path: string) {
    const extensions = entry.session.extensions
    try {
      await this.library(entry)
      this.removeFromSession(entry, id)
      entry.loaded.delete(id)
      const loaded = await extensions.loadExtension(path)
      if (loaded.id !== id) {
        this.removeFromSession(entry, loaded.id)
        throw new Error(`The folder holds the extension ${loaded.id}, not ${id}.`)
      }
      entry.loaded.set(id, path)
      entry.failed.delete(id)
      this.parts.installer.loaded(entry.identity, id)
    } catch (err) {
      entry.failed.set(id, { path, message: errorMessage(err) })
      this.parts.installer.loaded(entry.identity, id, errorMessage(err))
    }
    entry.actions?.forget(id)
    this.loadedOrNot(entry)
  }

  private unloadNow(entry: IdentityRuntime, id: ExtensionId) {
    const was = entry.loaded.delete(id) || entry.failed.delete(id)
    try {
      this.removeFromSession(entry, id)
    } catch {
      /* gone with its session */
    }
    const open = this.popups.open
    if (open?.identity === entry.identity && open.id === id) this.popups.close()
    entry.actions?.forget(id)
    if (was) this.loadedOrNot(entry)
  }

  /** Removes a loaded extension from the session, as the runtime's own doing (`removedElsewhere` lets it be). */
  private removeFromSession(entry: IdentityRuntime, id: ExtensionId) {
    if (!entry.session.extensions.getExtension(id)) return
    // Consumed by its `extension-unloaded`, whenever Electron sends it (a stale one only misses a store removal).
    entry.removing.add(id)
    entry.session.extensions.removeExtension(id)
  }

  /**
   * An extension left the session without the runtime: the store page's "Remove from Chrome" (its library deletes the
   * files too). Removed from the identity as Settings' Remove would, so its row does not stay "missing".
   */
  private removedElsewhere(entry: IdentityRuntime, id: ExtensionId) {
    if (entry.removing.delete(id) || !entry.loaded.has(id)) return
    entry.loaded.delete(id)
    entry.actions?.forget(id)
    this.loadedOrNot(entry)
    void this.parts.installer.remove(entry.identity, id).catch(() => {})
  }

  /** An extension loaded, failed or unloaded: the toolbars and the lists (`changed`) read again. */
  private loadedOrNot(entry: IdentityRuntime) {
    this.changed(entry.identity)
    this.host.emit.changed({ identity: entry.identity })
  }

  /**
   * electron-chrome-extensions on the identity's session, made before its first extension loads: its preloads first,
   * then the namespace workaround's (`browser-namespace.ts`), then the tabs opened so far.
   */
  private async library(entry: IdentityRuntime): Promise<ElectronChromeExtensions> {
    if (entry.library) return entry.library
    const Library = await chromeExtensionsLibrary()
    const library = new Library({
      session: entry.session,
      createTab: async (details) => this.openTab(entry, details.url ?? 'about:blank'),
      selectTab: (wc) => entry.tabs.get(wc)?.select(),
      // Also called for a tab already destroyed (the library listens to `destroyed`).
      removeTab: (wc) => {
        if (!wc.isDestroyed()) wc.close()
      },
      createWindow: async (details) => {
        // Renshi has no windows of an extension's: each address it asks for opens as a tab (its "window": `windowTabs`).
        const urls = details.url === undefined ? ['about:blank'] : Array.isArray(details.url) ? details.url : [details.url]
        const creator = entry.creator
        let window: BaseWindow | undefined
        for (const url of urls) {
          const [wc, opened] = this.openTab(entry, url)
          window = opened
          if (creator) entry.windowTabs.set(creator, [...(entry.windowTabs.get(creator) ?? []).filter((t) => !t.isDestroyed()), wc])
        }
        return window!
      },
      // The only window the library knows is Renshi's: never closed for an extension (`guardAppWindow` too).
      removeWindow: () => {},
      // Optional permissions are refused in v1 (decision 13).
      requestPermissions: async () => false
    })
    for (const type of ['service-worker', 'frame'] as const)
      entry.session.registerPreloadScript({ id: NAMESPACE_PRELOAD_IDS[type], type, filePath: extensionPreload('namespace') })
    library.on('browser-action-popup-created', (popup: PopupLike) => this.popups.created(popup, entry.identity))
    // An extension never minimizes, resizes or closes Renshi's window: `windows.remove` closes the tabs its own
    // `windows.create` opened, `windows.update` changes nothing.
    guardAppWindow(library, {
      creating: (extensionId, create) => {
        entry.creator = extensionId ?? null
        try {
          return create()
        } finally {
          entry.creator = null
        }
      },
      remove: (extensionId) => {
        const tabs = extensionId ? entry.windowTabs.get(extensionId) : undefined
        if (!tabs) return
        entry.windowTabs.delete(extensionId!)
        for (const wc of tabs) if (!wc.isDestroyed()) wc.close()
      }
    })
    entry.library = library
    entry.actions = new ActionState(library, () => this.changed(entry.identity), pngDataUrl)
    for (const [wc, { owner }] of entry.tabs) if (!wc.isDestroyed()) this.giveTab(entry, library, wc, owner.window)
    if (entry.active && !entry.active.isDestroyed() && entry.tabs.has(entry.active)) library.selectTab(entry.active)
    return library
  }

  /**
   * A tab to the library, in its app window. A window it did not have yet (the app's window opened again, macOS) is
   * its current one from then on: `chrome.windows.getCurrent` and `tabs.query({ currentWindow })` find it.
   */
  private giveTab(entry: IdentityRuntime, library: ElectronChromeExtensions, wc: WebContents, window: BaseWindow) {
    library.addTab(wc, window)
    if (entry.window === window) return
    entry.window = window
    currentWindow(library, window)
  }

  /**
   * Opens a tab an extension asked for: in its owner (`pickOwner`), else in a browser the host opens on the identity
   * (none open on it, or every one controlled). The window is the one of the browser it opened in.
   */
  private openTab(entry: IdentityRuntime, url: string): [WebContents, BaseWindow] {
    const owner = pickOwner(entry.owners)
    if (owner) return [owner.openTab(url), owner.window]
    const opened: WebContents[] = (entry.capture = [])
    try {
      this.host.openTab(entry.identity, url)
    } finally {
      entry.capture = null
    }
    const wc = opened.find((c) => !c.isDestroyed())
    const window = wc && entry.tabs.get(wc)?.owner.window
    if (!wc || !window) throw new Error('No browser on this identity could open the tab.')
    return [wc, window]
  }
}

/** The options page the loaded extension's manifest names (`options_ui.page`, else `options_page`), if any. */
function optionsPage(session: Session, id: ExtensionId): string | undefined {
  const manifest = session.extensions.getExtension(id)?.manifest as { options_ui?: { page?: string }; options_page?: string } | undefined
  return manifest?.options_ui?.page || manifest?.options_page || undefined
}

import type { IpcMainInvokeEvent, Session, WebContents, WebFrameMain } from 'electron'
import type { IdentityExtension } from '../../shared'

/**
 * The Chrome Web Store's own "Add to Chrome" (electron-chrome-web-store, pinned), on an identity's partition only (a
 * Private one never gets the library: `privateStorePage` finds the store page in its tab instead, 6b). The library is
 * used for its page integration only: its `loadExtensions` and `autoUpdate` are off, and `beforeInstall` is Renshi's
 * consent. The installer downloads, checks and adds the extension itself, then answers `allow`: the library's own
 * install finds it loaded and only tells the page. The library adds no `webRequest` handler (0.13.0: checked by
 * `store.test.ts`).
 *
 * Its IPC is not trusted as it is: it lets any origin that starts with the store's in (a lookalike host), and its
 * `chrome.management.uninstall` deletes `<extensionsPath>/<id>` with no check of the id or of the user. Every handler
 * it registers goes through `guardStoreChannel`: the store's exact origin, on a session set up here, else nothing; its
 * `chrome.management` handlers are replaced by Renshi's (`StoreGate.management`); in a tab a chat controls only the
 * constant answers go through; a channel this file does not know is refused.
 */

/** The only origin the store's calls are taken from. */
export const STORE_ORIGIN = 'https://chromewebstore.google.com'

/** `chrome.management`'s calls: never the library's, Renshi's own. */
export const MANAGEMENT_CHANNELS = ['chrome.management.getAll', 'chrome.management.setEnabled', 'chrome.management.uninstall'] as const
export type ManagementChannel = (typeof MANAGEMENT_CHANNELS)[number]

/** The library's answers that say nothing of the extensions and change nothing: also given in a tab a chat controls. */
const CONSTANT_CHANNELS = new Set([
  'chromeWebstore.enableAppLauncher',
  'chromeWebstore.getBrowserLogin',
  'chromeWebstore.getFullChromeVersion',
  'chromeWebstore.getIsLauncherEnabled',
  'chromeWebstore.getMV2DeprecationStatus',
  'chromeWebstore.getReferrerChain',
  'chromeWebstore.getStoreLogin',
  'chromeWebstore.getWebGLStatus',
  'chromeWebstore.isInIncognitoMode',
  'chromeWebstore.setStoreLogin',
  'chrome.runtime.getManifest'
])

/** The library's answers about or changing the extensions: only in a tab no chat controls. */
const EXTENSION_CHANNELS = new Set([
  'chromeWebstore.beginInstall',
  'chromeWebstore.completeInstall',
  'chromeWebstore.getExtensionStatus',
  'chromeWebstore.install',
  'chromeWebstore.isPendingCustodianApproval'
])

/** Every channel 0.13.0 registers (`store.test.ts` holds the library to it). */
export const STORE_CHANNELS: readonly string[] = [...CONSTANT_CHANNELS, ...EXTENSION_CHANNELS, ...MANAGEMENT_CHANNELS]

/** What the store's page is told when it may not (the library's `Result`). */
export const STORE_REFUSED = 'user_cancelled'

/** What the library gives `beforeInstall` (its `ExtensionInstallDetails`). */
export interface StoreInstallDetails {
  id: string
  localizedName: string
  manifest: Record<string, unknown>
  icon: { isEmpty(): boolean; toDataURL(): string }
  frame: WebFrameMain
}

export type StoreAnswer = { action: 'allow' | 'deny' }

export type StoreIpcHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

/** electron-chrome-web-store's `installChromeWebStore`, as the installer calls it. */
export type InstallChromeWebStore = (
  options: {
    session: Session
    extensionsPath: string
    loadExtensions: false
    autoUpdate: false
    beforeInstall: (details: StoreInstallDetails) => Promise<StoreAnswer>
  },
  /** Every IPC handler the library registers goes through this, and what it returns is registered instead. */
  guard: (channel: string, handler: StoreIpcHandler) => StoreIpcHandler
) => Promise<void>

/** What the store needs from Electron (`install-electron.ts`), given to the installer so it is tested on fakes. */
export interface StoreElectron {
  installChromeWebStore: InstallChromeWebStore
  session(partition: string): Session
  /** The tab a frame of the store's page belongs to. */
  contentsOf(frame: WebFrameMain): WebContents | null
  /** The user's yes or no to a question about the tab's page (a native message box over the app's window). */
  confirm(wc: WebContents, words: { title: string; body: string; button: string }): Promise<boolean>
  /** Every main-frame navigation (in-page ones too) of the partition's tabs, from now on. */
  watchPages(partition: string, listener: (wc: WebContents, url: string) => void): void
}

/** What a session set up for the store answers besides the library (the installer's, per identity). */
export interface StoreGate {
  /** The tab is in a browser a chat controls. */
  controlled(wc: WebContents): boolean
  /** Renshi's `chrome.management`, called only from the store's exact origin. */
  management(channel: ManagementChannel, event: IpcMainInvokeEvent, args: unknown[]): unknown
}

/** The sessions set up for the store, with their gate: ipcMain is the app's, so this is too. */
const gates = new Map<Session, StoreGate>()

/** `url` is a page of the store itself: its exact origin (no lookalike host, no other port or scheme). */
export function isStoreUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    return new URL(url).origin === STORE_ORIGIN
  } catch {
    return false
  }
}

/**
 * The frame that called is the store's page: its origin and its URL exactly the store's, and the tab's top frame. The
 * library's preload runs in sub-frames of identity tabs too (`nodeIntegrationInSubFrames`, for the walls): the store
 * framed by another page reaches nothing.
 */
function fromStore(event: Pick<IpcMainInvokeEvent, 'senderFrame'>): boolean {
  const frame = event.senderFrame
  return !!frame && !frame.parent && frame.origin === STORE_ORIGIN && isStoreUrl(frame.url)
}

/**
 * The handler registered for one of the library's channels: the store's exact origin on a session set up here, else
 * nothing; `chrome.management` answered by the session's gate; in a controlled tab, only the constant answers (an
 * install is told no); an unknown channel refused.
 */
export function guardStoreChannel(channel: string, library: StoreIpcHandler): StoreIpcHandler {
  return async (event, ...args) => {
    const gate = gates.get(event.sender.session)
    if (!gate || !fromStore(event)) return undefined
    if ((MANAGEMENT_CHANNELS as readonly string[]).includes(channel)) return gate.management(channel as ManagementChannel, event, args)
    if (CONSTANT_CHANNELS.has(channel)) return library(event, ...args)
    if (!EXTENSION_CHANNELS.has(channel)) return undefined
    if (gate.controlled(event.sender)) return channel === 'chromeWebstore.beginInstall' ? { result: STORE_REFUSED } : undefined
    return library(event, ...args)
  }
}

/** A store page whose "Add to Chrome" a Private browser would show (an extension's page): its address, else null. */
export function privateStorePage(url: string): string | null {
  if (!isStoreUrl(url)) return null
  const page = new URL(url)
  return /^\/detail\/(?:[^/]+\/)?[a-p]{32}(?:\/|$)/.test(page.pathname) ? page.href : null
}

/**
 * One extension as the store page's `chrome.management.getAll` gets it: what the store shows of an extension it
 * listed (on or off, its name and version), never its permissions, options or icons.
 */
export function storeExtensionInfo(extension: Pick<IdentityExtension, 'id' | 'name' | 'version' | 'off'>) {
  return {
    id: extension.id,
    name: extension.name,
    shortName: extension.name,
    version: extension.version,
    enabled: !extension.off,
    type: 'extension',
    installType: 'normal',
    isApp: false,
    mayDisable: true,
    offlineEnabled: false,
    description: '',
    homepageUrl: '',
    updateUrl: '',
    optionsUrl: '',
    icons: [],
    permissions: [],
    hostPermissions: []
  }
}

/** The store's icon of the extension as a data URL (the renderer's CSP allows only `data:` images), if it has one. */
export function storeIcon(details: StoreInstallDetails): string | undefined {
  try {
    return details.icon.isEmpty() ? undefined : details.icon.toDataURL()
  } catch {
    return undefined
  }
}

/**
 * Sets the store up on an identity's partition once. `beforeInstall` and `gate` are the installer's. Called before any
 * of its pages loads (the library registers its preload on the session).
 */
export class WebStore {
  private done = new Set<string>()

  constructor(private electron: () => StoreElectron | Promise<StoreElectron>) {}

  setUp(partition: string, extensionsPath: string, beforeInstall: (details: StoreInstallDetails) => Promise<StoreAnswer>, gate: StoreGate): Promise<void> {
    if (this.done.has(partition)) return Promise.resolve()
    this.done.add(partition)
    const run = (electron: StoreElectron) => {
      const session = electron.session(partition)
      gates.set(session, gate)
      return electron.installChromeWebStore({ session, extensionsPath, loadExtensions: false, autoUpdate: false, beforeInstall }, guardStoreChannel)
    }
    const electron = this.electron()
    // Already loaded: the library registers its preload now, before the caller's first page.
    return (electron instanceof Promise ? electron.then(run) : run(electron)).catch((err: unknown) => {
      this.done.delete(partition)
      console.error('The Chrome Web Store could not be set up:', err)
    })
  }
}

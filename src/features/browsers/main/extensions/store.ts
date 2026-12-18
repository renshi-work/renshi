import type { Session, WebContents, WebFrameMain } from 'electron'

/**
 * The Chrome Web Store's own "Add to Chrome" (electron-chrome-web-store, pinned), on an identity's partition or a
 * Private one. The library is used for its page integration only: its `loadExtensions` and `autoUpdate` are off, and
 * `beforeInstall` is Renshi's consent. On an identity the installer downloads, checks and adds the extension itself,
 * then answers `allow`: the library's own install finds it loaded and only tells the page. A Private browser answers
 * `deny` and says it has none (6b). The library adds no `webRequest` handler (0.13.0: checked by `store.test.ts`).
 */

/** What the library gives `beforeInstall` (its `ExtensionInstallDetails`). */
export interface StoreInstallDetails {
  id: string
  localizedName: string
  manifest: Record<string, unknown>
  icon: { isEmpty(): boolean; toDataURL(): string }
  frame: WebFrameMain
}

export type StoreAnswer = { action: 'allow' | 'deny' }

/** electron-chrome-web-store's `installChromeWebStore`, as the installer calls it. */
export type InstallChromeWebStore = (options: {
  session: Session
  extensionsPath: string
  loadExtensions: false
  autoUpdate: false
  beforeInstall: (details: StoreInstallDetails) => Promise<StoreAnswer>
}) => Promise<void>

/** What the store needs from Electron (`install-electron.ts`), given to the installer so it is tested on fakes. */
export interface StoreElectron {
  installChromeWebStore: InstallChromeWebStore
  session(partition: string): Session
  /** The tab a frame of the store's page belongs to. */
  contentsOf(frame: WebFrameMain): WebContents | null
}

/** The store's answer when the page is in a Private browser: none, and `privateStore` tells the window (6b). */
export function privateStoreAnswer(details: StoreInstallDetails, tell: (url: string) => void): StoreAnswer {
  let url = 'https://chromewebstore.google.com/'
  try {
    const page = new URL(details.frame.url)
    if (page.hostname === 'chromewebstore.google.com') url = page.href
  } catch {
    // the frame is gone: the store's home
  }
  tell(url)
  return { action: 'deny' }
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
 * Sets the store up on a partition once: `identity` null for a Private one. `beforeInstall` is the installer's. Called
 * before any of its pages loads (the library registers its preload on the session).
 */
export class WebStore {
  private done = new Set<string>()

  constructor(private electron: () => StoreElectron | Promise<StoreElectron>) {}

  setUp(partition: string, extensionsPath: string, beforeInstall: (details: StoreInstallDetails) => Promise<StoreAnswer>): Promise<void> {
    if (this.done.has(partition)) return Promise.resolve()
    this.done.add(partition)
    const run = (electron: StoreElectron) =>
      electron.installChromeWebStore({ session: electron.session(partition), extensionsPath, loadExtensions: false, autoUpdate: false, beforeInstall })
    const electron = this.electron()
    // Already loaded: the library registers its preload now, before the caller's first page.
    return (electron instanceof Promise ? electron.then(run) : run(electron)).catch((err: unknown) => {
      this.done.delete(partition)
      console.error('The Chrome Web Store could not be set up:', err)
    })
  }
}

import type { Handlers } from '../../../../shared/ipc-contract'
import type { BrowserId } from '../../../../shared/core/ids'
import type { BrowserExtensionsCalls } from '../../shared'
import type { WorkspaceBrowser } from '../workspace-browser'
import type { BrowserExtensions } from './index'

/** What `window.api.browserExtensions`' handlers need (given in src/main/index.ts). */
export interface BrowserExtensionsHandlersDeps {
  /** The window's extensions; null before the window is (or after it closed). */
  extensions(): BrowserExtensions | null
  /** A browser of any open session, by its id. */
  browser(id: BrowserId): WorkspaceBrowser | undefined
}

/** Main's side of `window.api.browserExtensions`: each call goes to the part that does it (`BrowserExtensions`). */
export function browserExtensionsHandlers(deps: BrowserExtensionsHandlersDeps): Handlers<BrowserExtensionsCalls> {
  const extensions = (): BrowserExtensions => {
    const found = deps.extensions()
    if (!found) throw new Error('Extensions are not available now.')
    return found
  }
  /** A browser on an identity, with its identity and its active tab's page. */
  const identityBrowser = (id: BrowserId) => {
    const browser = deps.browser(id)
    if (!browser) throw new Error('That browser is closed.')
    const identity = browser.meta.kind === 'identity' && !browser.meta.legacyPartition ? browser.meta.identity : undefined
    if (!identity) throw new Error('A Private browser has no extensions.')
    return { identity, tab: browser.current().view.webContents }
  }
  return {
    list: (identity) => extensions().installer.list(identity),
    prepare: (identity, from) => extensions().installer.prepare(identity, from),
    install: (token, options) => extensions().installer.install(token, options),
    cancel: (token) => extensions().installer.cancel(token),
    remove: (identity, id) => extensions().installer.remove(identity, id),
    reload: (identity, id) => extensions().installer.reload(identity, id),
    checkUpdate: (identity, id) => extensions().installer.checkUpdate(identity, id),
    review: (identity, id) => extensions().installer.review(identity, id),
    openPopup(browserId, id, anchor) {
      const { identity, tab } = identityBrowser(browserId)
      return extensions().runtime.openPopup(identity, tab, id, anchor)
    },
    closePopup: () => deps.extensions()?.runtime.closePopup(),
    consents: async () => deps.extensions()?.installer.consents() ?? [],
    async openOptions(identity, id, browserId) {
      if (browserId && identityBrowser(browserId).identity !== identity) throw new Error('That browser is on another identity.')
      const all = extensions()
      // Not loaded yet this launch (no browser on the identity opened): its manifest says; the tab loads it.
      const url = all.runtime.optionsUrl(identity, id) ?? (await all.installer.optionsUrl(identity, id))
      if (!url) throw new Error('This extension has no options page.')
      return all.host.openTab(identity, url, browserId)
    }
  }
}

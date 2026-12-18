import { ClearIdentityDialog } from './ClearIdentityDialog'
import { CloseBrowserDialog } from './CloseBrowserDialog'
import { ExtensionConsentDialog } from './extensions/ExtensionConsentDialog'
import { RemoveExtensionDialog } from './extensions/RemoveExtensionDialog'
import type { StripChat, WorkspaceBrowsers } from './use-workspace-browsers'

/**
 * What the browsers ask before acting: "Close ‹name›?" while an agent acts in the browser, an identity's Clear
 * sign-ins, the store's "Add to Chrome" (the consent, 2b) and Remove ‹extension›… from the toolbar's menus (4j). Inside
 * `container` (the workspace panel while it is shown), else over the window.
 */
export function WorkspaceBrowserDialogs<C extends StripChat>({ browsers, container }: { browsers: WorkspaceBrowsers<C>; container: HTMLElement | null }) {
  return (
    <>
      <CloseBrowserDialog browser={browsers.closing} container={container} onClose={browsers.stopClosing} />
      <ClearIdentityDialog identity={browsers.clearing} container={container} onClose={browsers.stopClearing} />
      <ExtensionConsentDialog prepared={browsers.consenting} container={container} onClose={browsers.stopConsenting} />
      <RemoveExtensionDialog target={browsers.removing} container={container} onClose={browsers.stopRemoving} />
    </>
  )
}

import { ClearIdentityDialog } from './ClearIdentityDialog'
import { CloseBrowserDialog } from './CloseBrowserDialog'
import type { StripChat, WorkspaceBrowsers } from './use-workspace-browsers'

/**
 * What the browsers' pills ask before acting: "Close ‹name›?" while an agent acts in the browser, and an identity's
 * Clear sign-ins. Inside `container` (the workspace panel while it is shown), else over the window.
 */
export function WorkspaceBrowserDialogs<C extends StripChat>({ browsers, container }: { browsers: WorkspaceBrowsers<C>; container: HTMLElement | null }) {
  return (
    <>
      <CloseBrowserDialog browser={browsers.closing} container={container} onClose={browsers.stopClosing} />
      <ClearIdentityDialog identity={browsers.clearing} container={container} onClose={browsers.stopClearing} />
    </>
  )
}

import { createContext, useContext } from 'react'

/**
 * Opens a URL in the workspace's browser (the one shown last, else a new private one) and shows it. Given by the
 * workspace (WorkspacePanel), read by `PageLink` in any tab; core, so a feature's page link need not reach the browsers.
 */
export const OpenInBrowserContext = createContext<(url: string) => void>(() => {})

export const useOpenInBrowser = () => useContext(OpenInBrowserContext)

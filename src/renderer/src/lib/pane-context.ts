import { createContext, useContext } from 'react'

/**
 * The pane a component is drawn in (the chat's, the workspace's), for a dialog it opens to cover that pane alone
 * (`DialogContent`'s `container`). Null where there is none, or while it is off screen: the dialog covers the window.
 */
export const PaneContext = createContext<HTMLElement | null>(null)

export const usePane = () => useContext(PaneContext)

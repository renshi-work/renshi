import { createContext } from 'react'

/**
 * Whether the page shows inside a Renshi screen (Notifications, an app's Settings tab): AppToolbar draws nothing there, a
 * link to another page opens the app full window, and the page must leave the keyboard alone. Given by the host (the
 * window's `AppHost`, or the frame's page), read by `useEmbedded` and `AppToolbar`.
 */
export const EmbeddedContext = createContext(false)

import { createContext } from 'react'
import type { BlockerFunction } from 'react-router'

/**
 * Whether the page shows inside a Renshi screen (Notifications, an app's Settings tab): AppToolbar draws nothing there, a
 * link to another page opens the app full window (but within its own subtree: `leavesEmbedded`), and the page must leave the keyboard alone. Given by the host (the
 * window's `AppHost`, or the frame's page), read by `useEmbedded` and `AppToolbar`.
 */
export const EmbeddedContext = createContext(false)

/** `path` is `within` or under it (`/settings`, `/settings/m/2`; not `/settingsx`). */
export const isWithin = (path: string, within: string | undefined) => {
  if (within === undefined) return false
  const root = within.replace(/\/+$/, '')
  return path === root || path.startsWith(`${root}/`)
}

/**
 * Whether an embedded page's move leaves it: a push to another page, unless both are in the page's own subtree
 * (`within`), which it follows in place. Renshi's own moves replace, and pass; so do steps back within.
 */
export const leavesEmbedded =
  (within: string | undefined): BlockerFunction =>
  ({ currentLocation, nextLocation, historyAction }) =>
    historyAction === 'PUSH' && nextLocation.pathname !== currentLocation.pathname && !(isWithin(currentLocation.pathname, within) && isWithin(nextLocation.pathname, within))

import { createContext, useContext, type ReactNode } from 'react'

/** An installed app that opens a link. */
export interface AppLinkTarget {
  /** Unique among a link's targets (the installation's id). */
  id: string
  /** The app's name: "Open in ‹app›". */
  app: string
  /** The installation's name, after the app's, when the app is installed several times. */
  installation?: string
  /** The app's logo. */
  icon: ReactNode
  /** Opens the item in a tab of the session's workspace; `name` (the link's words) is the tab's name until the page gives its own. */
  open: (name?: string) => void
}

/**
 * The apps that open a link of the chat, a document or the notes. SessionView gives it, so the links never import the apps; without it (an app's
 * page, the Marketplace) links open in the browser.
 */
export interface AppLinks {
  /** The apps that know `href`, the one a plain click opens first; none for any other link. */
  targets: (href: string) => AppLinkTarget[]
}

export const AppLinksContext = createContext<AppLinks | null>(null)

export const useLinkApps = (href: string | undefined): AppLinkTarget[] => {
  const links = useContext(AppLinksContext)
  return (href && links?.targets(href)) || []
}

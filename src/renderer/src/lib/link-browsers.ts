import { createContext, useContext, type ReactNode } from 'react'

/** One of Renshi's browsers a link can be sent to: Private, or an identity. */
export interface LinkBrowserTarget {
  /** Unique among the targets. */
  id: string
  /** "Private", or the identity's name. */
  name: string
  /** Its mark. */
  icon: ReactNode
  /** Opens the link in the user's own browser on it, shown in the workspace. */
  open: (href: string) => void
}

/**
 * The browsers the web links of a chat, a document or the notes open in (Settings → Browser → Open links in). A chat
 * and the workspace give it, so the links never import the browsers; without it (an app's page, the Marketplace) links
 * open in the main browser.
 */
export interface LinkBrowsers {
  /** Renshi's browser. Absent: the chat has none ("No profile"), its links open in the main browser whatever was chosen. */
  renshi?: {
    /** The one links open in; null: the main browser, and ⌘/Ctrl-click opens `open`'s. */
    chosen: LinkBrowserTarget | null
    /** Private, then the identities. */
    all: LinkBrowserTarget[]
    /** Opens a link in the browser at hand: the chat's, or the workspace's. */
    open: (href: string) => void
  }
  /** Shows the setting. */
  onSettings: () => void
}

export const LinkBrowsersContext = createContext<LinkBrowsers | null>(null)

export const useLinkBrowsers = (): LinkBrowsers | null => useContext(LinkBrowsersContext)

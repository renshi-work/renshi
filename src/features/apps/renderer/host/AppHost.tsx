import type { ReactNode } from 'react'
import { appKey, type AppSource } from '../../shared'
import { AppFrame } from './AppFrame'
import type { FrameResult } from './frame-host'

/** What the place showing the app puts in Renshi's row (AppBar). */
export interface AppHostBar {
  /** The view's name; the app's own name without. */
  title?: string
  /** The installation's name, when there are several. */
  subtitle?: string
  /** After the name (the "not on the saved page" dot). */
  /** The page Home goes to: the view's saved page; else the page the host opened at. */
  home?: string
  /** "Add as view" / "Added". */
  actions?: ReactNode
  /** ⋯'s items. */
  menu?: ReactNode
  /** Before the icon and after ⋯ (a full-screen page: the sidebar toggle, the window controls' room). */
  leading?: ReactNode
  trailing?: ReactNode
  /** The row is the window's title bar: taller, and it drags the window. */
  chrome?: boolean
  /** The row shows the logo and the name; off where the place already shows them (a workspace tab's pill). Default on. */
  named?: boolean
  /** No row at all: a page of the app embedded in Renshi's own (its settings page in Settings → Apps). */
  hidden?: boolean
}

/** Where and how a place shows an app. */
export interface AppHostProps {
  source: AppSource
  /** Changes when the app's files may have changed: it is compiled again (on the page it was on). */
  version: number | string
  onCount?: (count: number | undefined) => void
  /** Where the router starts the first time: the view's saved path. */
  path?: string
  /** The view's slot (`viewSlot`) or the page's id: its history outlives this host. */
  slot?: string
  /** The project of the session it shows in: whose settings the app reads where they are kept per project. */
  project?: string
  bar?: AppHostBar
  /** The page's path (pathname + search) each time it changes. */
  onPath?: (path: string) => void
  /**
   * Embedded: the host shows one page of the app inside a Renshi screen, `path`, and follows it without compiling again.
   * No row of Renshi's, no AppToolbar; a link to another page of the app comes here instead of being followed.
   */
  onLeave?: (path: string) => void
  /**
   * Embedded: the page's own subtree (`/settings` for its settings page in Settings): a link to it or a path under it is
   * followed in place, with Back; only a link elsewhere comes to `onLeave`.
   */
  within?: string
  /** The item's address on the web, when known: offered in the browser when the page says the item cannot be opened. */
  webUrl?: string
  /** The page says its item does not exist or is out of reach (it threw a 404 `Response`), or no longer does. */
  onMissing?: (missing: boolean) => void
  /** Inside a Renshi scroller (an app's settings page in Settings): the page is as tall as its content. */
  inScroller?: boolean
  /** The session whose workspace shows the page: its files are within the app's reach (a preview's own session is). */
  sessionId?: string
  /**
   * SDK 1.6: the page shows an own tool's call in a chat (`AppResult`), embedded: it reads the call (`useToolCall`),
   * may send the user's message and tell the agent. Such a frame gets no Renshi key and sends none up.
   */
  result?: FrameResult
}

/**
 * Runs an app (features/apps) for a place in Renshi: its page in a frame of its own (`AppFrame`, docs/adr/0007), which
 * gets Renshi's React, React Router, `@renshi/ui`, `lucide-react` and `@renshi/app` over its port, never Renshi's own powers.
 * main compiles the app's folder into one module; its Tailwind classes come as CSS from main.
 *
 * The app exports `routes` (React Router route objects; a default-exported component is a one-page app). Each place
 * runs one memory router (in the frame) under Renshi's row (AppBar, here), which drives it: Back / Forward / Reload and
 * the page's path. A view's host passes its `slot` (`viewSlot`): the router's history lives in lib/app-views.ts, so
 * the next host of that view starts where this one was. Without a slot (a preview) it lives as long as the host.
 */
export function AppHost(props: AppHostProps) {
  return <AppFrame key={appKey(props.source)} {...props} />
}

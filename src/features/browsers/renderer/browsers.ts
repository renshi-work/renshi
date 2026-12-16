import { browserBaseName, browserLabel, browserName } from '../shared'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { BrowserKind, BrowserSettings, BrowserState, SessionBrowser } from '../shared'

/** A chat as the browsers show it (its badge and name); the session's ChatMeta is one. */
export interface BrowserChat {
  id: ChatId
  slot: number
  name: string
  closedAt?: number
}

/** A browser of the session, as its pill and panel show it (`C`: what its driver is). */
export interface WorkspaceBrowser<C extends BrowserChat = BrowserChat> {
  id: BrowserId
  /** The name it was given, else its kind and number: "Checkout", "Private 2", "Admin". */
  name: string
  /** Its tab's label: the name it was given, else its page's title or site, else "New tab"; with several pages, `name`. */
  label: string
  /** Its group's name: its identity's, or "Private". */
  groupName: string
  kind: BrowserKind
  meta: SessionBrowser
  /** The chat whose agent drives it; unset: the user's own. */
  driver?: C
  state: BrowserState | null
}

/** The Tabs value of a browser's panel in the workspace (its pill's key: `browser:<id>`). */
export const browserTabValue = (id: string) => `browser:${id}`

/** The session's browsers, in tab order. */
export function sessionBrowsers<C extends BrowserChat>(
  data: { meta: { browsers?: SessionBrowser[]; chats: C[] }; browsers?: Record<BrowserId, BrowserState | null> },
  settings: BrowserSettings
): WorkspaceBrowser<C>[] {
  return (data.meta.browsers ?? []).map((meta) => ({
    id: meta.id,
    name: browserName(meta, settings),
    label: browserLabel(meta, data.browsers?.[meta.id], settings),
    groupName: browserBaseName(meta, settings),
    kind: meta.kind,
    meta,
    driver: meta.driver ? data.meta.chats.find((c) => c.id === meta.driver && !c.closedAt) : undefined,
    state: data.browsers?.[meta.id] ?? null
  }))
}

/** The session's browsers by identity: the project's order of identities (then any other), Private last; opening order within one. */
export function inIdentityOrder<C extends BrowserChat>(browsers: WorkspaceBrowser<C>[], settings: BrowserSettings, project: string): WorkspaceBrowser<C>[] {
  const order = [
    ...(settings.projects[project]?.browserIdentities ?? []).map((p) => p.identity),
    ...settings.browserIdentities.map((i) => i.id)
  ]
  const rank = (b: WorkspaceBrowser<C>) =>
    b.kind === 'identity' && b.meta.identity ? order.indexOf(b.meta.identity) + 1 || order.length + 1 : Infinity
  return browsers.map((b, i) => ({ b, i, r: rank(b) })).sort((x, y) => x.r - y.r || x.i - y.i).map(({ b }) => b)
}

/** The browser each session showed last (for "Open browser" and coming back to the session). Per launch. */
const lastShown = new Map<string, BrowserId>()

export function lastShownBrowser(sessionId: string): BrowserId | undefined {
  return lastShown.get(sessionId)
}

export function rememberShownBrowser(sessionId: string, browserId: BrowserId) {
  lastShown.set(sessionId, browserId)
}

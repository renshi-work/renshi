/**
 * The browsers feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { BrowserKind, ViewportPreset } from '../../../shared/core/browsers'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { BrowserExtensionsState, IdentityExtension } from './extensions'
import type { ChromeImportRecord, ChromiumBrowser } from './chrome-import'

export type { BrowserKind, ViewportPreset }


/**
 * A browser of a session, shown as a tab of its workspace. At most one chat drives it (its agent's browser tools act
 * on it); the user can always use it.
 */
export interface SessionBrowser {
  id: BrowserId
  kind: BrowserKind
  /** The identity it is open on (kind `identity`): a BrowserIdentity id. */
  identity?: string
  /** Its number among the open browsers of its kind (or identity) when it opened: "Private 2". 1 shows no number. */
  ordinal: number
  /** The name the user or the agent gave it ("Checkout"); unset: it goes by its number in its identity's group. */
  name?: string
  /** The chat whose agent drives it; unset: nobody does (the user's own). */
  driver?: ChatId
  /** Who opened it: the user, or a chat's agent. Closing that chat closes it; one the user handed over comes back. */
  openedBy: 'user' | ChatId
  /** A chat's browser from before session browsers: that chat's partition, kept until the chat is deleted. Labelled Private. */
  legacyPartition?: string
  createdAt: number
  /**
   * Its driver's agent stopped at a sign-in and asked the user to do it (`ask_user_to_sign_in`, 5c–5e): the card in
   * that chat says what to do; `taken` once the user took the browser back. Gone when given back or dismissed.
   */
  handOff?: { chat: ChatId; /** The site's host, "github.com". */ site?: string; taken?: true }
}

/** One tab of a session's browser, as the row of pages shows it. */
export interface BrowserTab {
  id: string
  url: string
  title: string
  loading: boolean
  /** Data URL of the page's icon. */
  favicon?: string
}

/** The session's browser: its tabs, and everything below about the active one. */
export interface BrowserState {
  tabs: BrowserTab[]
  /** Id of the tab shown (and driven by the toolbar); null when every tab was closed. */
  activeTab: string | null
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  viewport: ViewportPreset
  /** Set while the user is recording this browser. */
  recording?: {
    startedAt: number
    steps: number
    issues: number
    /** The chat it goes to unless the user picks another when stopping (the one on screen when it started). */
    chat?: ChatId
  }
  /** The user is choosing an element to comment on. */
  picking?: boolean
  /** Chrome DevTools is open under the page. */
  devtools?: boolean
  /** Console errors and warnings the page logged since its last navigation. */
  console?: { errors: number; warnings: number }
  /** The agent is using this browser (its tools ran recently in this turn). */
  agent?: boolean
  /** The active tab's page zoom in percent, when it is not 100. */
  zoom?: number
  /** The active tab's find in page, while its row is open: what is searched, the current match (1-based, 0: none) and the count. */
  find?: BrowserFind
  /** Its identity's Chrome extensions (shared/extensions.ts); absent on a Private or legacy browser, which has none. */
  extensions?: BrowserExtensionsState
}

export interface BrowserFind {
  query: string
  active: number
  matches: number
}

/** The page zoom keys: in, out, back to 100 %. */
export type ZoomDirection = 'in' | 'out' | 'reset'


/**
 * A page a browser identity (or every Private browser) keeps at hand, in every project: on the bookmarks bar, first in
 * the address bar's suggestions, in the agent's briefing.
 */
export interface Bookmark {
  id: string
  name: string
  /** A plain address, opened as it is in every session. */
  url: string
  /** What the page is, for the agent ("Every email staging sends lands here"). */
  description?: string
}

/**
 * One page a browser landed on, as History lists it (main/browser-history.ts). Kept per identity (every project), and
 * for Private browsers per project.
 */
export interface HistoryVisit {
  id: string
  /** Epoch ms. */
  at: number
  url: string
  title: string
  /** The project (folder) of the session it happened in. */
  project: string
  /** The agent was driving the browser. */
  agent?: boolean
  /** The user typed or picked the address (address bar, suggestion, bookmark), not a link. */
  typed?: boolean
  /** Brought over from that browser's history (Import from Chrome): no project of its own, shown in every project of the identity. */
  imported?: ChromiumBrowser
}

/** A page of a browser's history, all its visits together (address bar suggestions, the new-tab page). */
export interface HistoryPage {
  url: string
  title: string
  visits: number
  typed: number
  lastVisit: number
  /** Visited in the session's project (else only in the identity's other projects). */
  here: boolean
  /** Every visit was the agent's. */
  agentOnly: boolean
}

/** What a History deletion takes, within the scope shown: some visits, every visit of a page, a time range, or all. */
export type HistoryDeletion = { ids: string[] } | { url: string } | { from: number; to: number } | { all: true }

/** The scope History shows: the session's project, or every project the identity was used in. */
export type HistoryScope = 'project' | 'all'

/** A named set of sign-ins kept on this computer (Settings → Browser). */
export interface BrowserIdentity {
  id: string
  name: string
  createdAt: number
  /** When a browser last opened on it. */
  lastUsedAt?: number
  /** The language its pages get (a BCP 47 tag, "fr-FR"): Accept-Language, navigator.language, Intl. Unset: the computer's. */
  language?: string
  /** The time zone its pages get (IANA, "Europe/Paris"). Unset: the computer's. */
  timeZone?: string
  /** prefers-color-scheme for its pages. Unset: the computer's. */
  colorScheme?: 'light' | 'dark'
  /** Its pages kept at hand, in every project, in the bookmarks bar's order. */
  bookmarks?: Bookmark[]
  /** What it is ("Shop admin, all permissions"): the agent reads it in every project that has it. */
  description?: string
  /** Its Chrome extensions, in the toolbar's order (shared/extensions.ts): in every browser on it, the user's alone to change. */
  extensions?: IdentityExtension[]
  /** What its last import from Chrome (or another Chromium browser) brought over (shared/chrome-import.ts): Renshi's to write. */
  fromChrome?: ChromeImportRecord
}

/** One of Renshi's browsers as a link is sent to it: a Private one, or one on an identity (its id). */
export type LinkBrowser = { kind: 'private' } | { kind: 'identity'; identity: string }

/**
 * Where the links of the chats open (Settings → Browser → Open links in): the computer's default browser, or Renshi's on
 * Private or an identity. `deleted`: the name of the identity links opened on until it was deleted; the row says so
 * until the user picks again.
 */
export type LinksOpenIn = { kind: 'main' } | { kind: 'private'; deleted?: string } | { kind: 'identity'; identity: string }

/** Whose bookmarks: a browser identity's id, or `'private'` (PRIVATE_BOOKMARKS) for every Private browser. */
export type BookmarkOwner = string

/** The settings of an identity its pages see, as `identity.configure` changes them (null: back to the computer's). */
export type IdentityPageSettings = Pick<BrowserIdentity, 'language' | 'timeZone' | 'colorScheme'>

/**
 * An identity given to a project: it is in the project's New browser menu and its agent opens it without asking. An
 * object (not a bare id) so an older Renshi still reads the file.
 */
export interface ProjectBrowserIdentity {
  /** BrowserIdentity.id */
  identity: string
}

/**
 * The part of the app's settings the browsers read and write: the identities, the Private browsers' bookmarks and each
 * project's identities. The rules here take and return it; `applySettingsAction` (src/main/settings) hands them the
 * whole settings and saves what they return.
 */
export interface BrowserSettings {
  browserIdentities: BrowserIdentity[]
  privateBookmarks?: Bookmark[]
  linksOpenIn?: LinksOpenIn
  projects: Record<string, BrowserProjectSettings>
}

/**
 * A site view: the user's own shortcut to a page, on an identity, kept in a project (`ProjectSettings.siteViews`). It is
 * listed with the apps' views in the workspace; opening it opens a new, regular browser on that identity at that URL,
 * named after it. In code "site view" keeps it apart from an app's `AppView` and Electron's `BrowserView`; the UI says
 * "view".
 */
export interface SiteView {
  id: string
  /** BrowserIdentity.id: deleting the identity drops its views in every project. */
  identity: string
  /** Checked like a bookmark's (`checkBookmarkUrl`): http or https, never a user name or password. */
  url: string
  name: string
  /** The page's icon as a data URL, under 64 KB (as a tab's). */
  favicon?: string
}

/** A project's settings as the browsers see them: the identities it uses and its site views (its other settings are kept as they are). */
export interface BrowserProjectSettings {
  browserIdentities?: ProjectBrowserIdentity[]
  siteViews?: SiteView[]
}

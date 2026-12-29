/**
 * Chrome extensions in identity browsers (docs/architecture/browser-extensions-plan.md): what settings keep of them,
 * what the window is shown, the agent's asks about them, and the `browserExtensions` contract
 * (`window.api.browserExtensions`). Plain types and pure helpers only: the preload imports this file.
 */
import { defineContract } from '../../../shared/ipc-contract'
import type { BrowserId } from '../../../shared/core/ids'
import type { Rect } from '../../../shared/core/workspace'

/** Chrome's id of an extension: 32 letters a–p (the store's, or derived from an unpacked folder's `key` or path). */
export type ExtensionId = string

export const EXTENSION_ID = /^[a-p]{32}$/

/** Where an extension came from: the Chrome Web Store (updated silently), or a folder of the user's (Load unpacked; Reload). */
export type ExtensionSource = { kind: 'store' } | { kind: 'unpacked'; path: string }

/**
 * An extension added to a browser identity (`BrowserIdentity.extensions`, in the toolbar's order): the user's choices
 * about it, kept in settings.json. Its files are main's (`<userData>/browser-extensions/<identity>/<id>/`, or the
 * unpacked folder), what it can do is read from its manifest. Every field is the user's alone
 * (`EXTENSION_ACCESS` in src/main/tools/settings-server/access.ts).
 */
export interface IdentityExtension {
  id: ExtensionId
  /** Its name, as its manifest gives it (localized), kept for the lists while its files are not read. */
  name: string
  version: string
  source: ExtensionSource
  addedAt: number
  /** Turned off: kept with its data, not loaded, out of the toolbar. */
  off?: true
  /** Its icon is in the toolbar, after the address bar. A new extension with a popup is pinned by itself. */
  pinned?: true
  /** "Agents can use it": it stays in the browsers a chat controls. Off for every extension until the user turns it on. */
  agents?: true
  /** The access the user agreed to when adding it (its manifest's permissions and host permissions): an update asking for more waits. */
  granted: string[]
  /** An update that asks for more than `granted`: downloaded, waiting, the extension off until the user reviews it. */
  pendingUpdate?: { version: string; asks: string[] }
}

/** How much of an extension works in Renshi, from its manifest: a warning grows with it; `none` cannot load and is refused. */
export type ExtensionSupport = 'full' | 'partial' | 'most-missing' | 'none'

/** One thing an extension does that Renshi's browser does not offer, in the user's words (Settings 4e, the consent 2b/2f). */
export interface ExtensionGap {
  /** "Unlocking with the 1Password app or Touch ID." */
  what: string
  /** "Renshi can’t connect an extension to another app." */
  why: string
  /** What still works: "Signing in to your account, filling and saving logins, the popup." */
  works?: string
}

/** What the one question before adding shows (2b, 2f, 4c; an update's review, 4k): asked by Renshi, answered by the user. */
export interface ExtensionConsent {
  identity: { id: string; name: string }
  /** The projects the identity is given to, by name: "It runs in every Work browser, in harbour-ops and harbourline-website." */
  projects: string[]
  /** `folder`: an unpacked one's, as the user knows it ("~/code/harbour-ext"). */
  extension: { id: ExtensionId; name: string; version: string; source: ExtensionSource['kind']; icon?: string; folder?: string }
  /** What it can do there, one line each: "Read and change your data on every site you open in Work". */
  can: string[]
  gaps: ExtensionGap[]
  support: ExtensionSupport
  /** It cannot load at all: why. The dialog has no "Add anyway". */
  refused?: string
  /** The review of an update that asks for more (4k; an unpacked folder read again): `can` lists only what is new. */
  update?: true
  /** The review of one agents can use (`IdentityExtension.agents`): the consent says so, with 4f/4g's warning. */
  agents?: true
  /** An unpacked folder inside a place agents work (a project's name, or "a session’s folder"): they could change it. */
  workFolder?: string
}

/** An extension read and waiting for the user's answer: `install(token)` adds it, `cancel(token)` drops it. */
export interface PreparedExtension {
  token: string
  consent: ExtensionConsent
}

/** What "Add extension" starts from: a Chrome Web Store link or id, or a folder (none: main asks with the OS's picker). */
export type ExtensionFrom = { kind: 'store'; link: string } | { kind: 'unpacked'; path?: string }

/** An extension as Settings → Browser → the identity lists it (4a–4k). */
export interface ExtensionView extends Omit<IdentityExtension, 'granted'> {
  /** Data URL of its icon (the renderer's CSP allows only `data:` images). */
  icon?: string
  description?: string
  /** `on`: loaded where its identity's browsers are open (or will be); `missing`: an unpacked folder that is gone. */
  status: 'on' | 'off' | 'update-waits' | 'missing' | 'failed'
  /** Why it failed to load, or what is wrong with its folder. */
  error?: string
  can: string[]
  gaps: ExtensionGap[]
  /** It has a toolbar popup (`action.default_popup`). */
  popup: boolean
  /** It has an options page. */
  options: boolean
}

/** One of the identity's extensions as a browser's toolbar shows it (1a–1d, 5a, 5b). */
export interface ToolbarExtension {
  id: ExtensionId
  name: string
  /** Data URL of its action's icon for the active tab. */
  icon?: string
  /** Its own badge for the active tab ("2" logins fit this site). */
  badge?: { text: string; color?: string }
  /** Its action's title for the active tab. */
  title?: string
  pinned: boolean
  off: boolean
  /** Hidden in this browser: a chat controls it and agents can't use this extension (`hiddenFromAgents`). */
  hidden: boolean
  popup: boolean
  options: boolean
}

/** A browser's extensions (`BrowserState.extensions`); absent on a Private or legacy browser, which has none. */
export interface BrowserExtensionsState {
  /** The identity's extensions in the toolbar's order (turned-off ones too: the puzzle lists them grey). */
  items: ToolbarExtension[]
  /** A chat controls the browser: what agents can't use is hidden in its pages. */
  controlled?: boolean
  /** The extension whose popup is open under its icon. */
  popup?: ExtensionId
}

/** How adding one goes, for the row under the toolbar (2c–2e) and the Settings list (4d). */
export type ExtensionProgress = {
  token: string
  identity: string
  id: ExtensionId
  name: string
  /** The browser the store's "Add to Chrome" was pressed in: its row shows it. */
  browserId?: BrowserId
} & (
  | { phase: 'adding'; received?: number; total?: number }
  | { phase: 'added'; popup: boolean; /** The one thing to know, repeated once (2d). */ note?: string }
  | { phase: 'failed'; message: string; retry: boolean }
  | { phase: 'canceled' }
)

/** An extension a chat's browser hides: it controls the browser (from given until taken back) and agents can't use it. */
export function hiddenFromAgents(extension: Pick<IdentityExtension, 'agents'>, controlled: boolean): boolean {
  return controlled && !extension.agents
}

/** The extension id a Chrome Web Store link (or a bare id) names, else null. */
export function storeExtensionId(link: string): ExtensionId | null {
  const text = link.trim()
  if (EXTENSION_ID.test(text)) return text
  let url: URL
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.hostname !== 'chromewebstore.google.com' && url.hostname !== 'chrome.google.com') return null
  if (url.hostname === 'chrome.google.com' && !url.pathname.startsWith('/webstore/')) return null
  const id = url.pathname.split('/').find((part) => EXTENSION_ID.test(part))
  return id ?? null
}

/** The Chrome Web Store, opened in a browser on the identity (4b) . */
export const CHROME_WEB_STORE_URL = 'https://chromewebstore.google.com/'

/** The settings actions only main applies (the installer): the window cannot send them (src/main/ipc/settings.ts). */
export const MAIN_ONLY_EXTENSION_ACTIONS: readonly string[] = ['extension.save', 'extension.remove', 'identity.imported', 'bookmark.import']

// ---- the agent's asks ----------------------------------------------------------------------------------------------

/**
 * The card of `request_browser_extension` (`PermissionRequest.input`, 5f and 5g): the agent asks to add an extension
 * to an identity, or to use one already there. Only the user answers; the agent never flips the switch itself.
 */
export interface ExtensionAsk {
  extensionAsk: true
  kind: 'add' | 'agents'
  identity: { id: string; name: string }
  extension: { id: ExtensionId; name: string; version?: string; icon?: string }
  /** What it can do (5f's "It can"); for `agents`, the warning lines (5g). */
  can: string[]
  /** For `agents`: the honest warning, as the switch's own (4f): "An agent could sign in with your passwords". */
  warning?: { title: string; body: string }
  /** For `add`: what does not work in Renshi, as the consent says it (2b, 2f). */
  gaps?: ExtensionGap[]
}

/** The labels of the card's answers, which come back as the question's answer (`answerQuestions`). */
export const EXTENSION_ASK_ANSWERS = {
  add: { no: 'Don’t add', mine: 'Add for me only', agents: 'Add and let agents use it' },
  agents: { no: 'Don’t allow', yes: 'Let agents use it' }
} as const

export const isExtensionAsk = (input: unknown): input is ExtensionAsk =>
  typeof input === 'object' && input !== null && 'extensionAsk' in input && input.extensionAsk === true

// ---- the contract -------------------------------------------------------------------------------------------------

/** What the renderer asks of main about identities' extensions: `window.api.browserExtensions`. */
export interface BrowserExtensionsCalls {
  /** The identity's extensions, in the toolbar's order (Settings 4a). */
  list(identity: string): Promise<ExtensionView[]>
  /**
   * Reads an extension before anything is added (a store link is downloaded, a folder read; no folder: the OS's picker,
   * null when the user cancels it). Rejects with what is wrong ("No manifest.json in ~/code/x. Pick the folder that holds it.").
   */
  prepare(identity: string, from: ExtensionFrom): Promise<PreparedExtension | null>
  /** The user said yes: adds the prepared extension (progress in `progress`). `agents`: "Add and let agents use it". */
  install(token: string, options?: { agents?: boolean }): Promise<void>
  /** The user said no, or stopped an adding in progress. */
  cancel(token: string): Promise<void>
  /** Removes it from the identity with what it keeps on this computer (4j). */
  remove(identity: string, id: ExtensionId): Promise<void>
  /** An unpacked extension's folder is read again and the extension reloaded. */
  reload(identity: string, id: ExtensionId): Promise<void>
  /** Checks the store for a newer version now; what happened, in a sentence. */
  checkUpdate(identity: string, id: ExtensionId): Promise<string>
  /** The waiting update that asks for more (4k), as the question to answer: `install(token)` takes it and turns it on. */
  review(identity: string, id: ExtensionId): Promise<PreparedExtension>
  /** Opens the extension's popup under its icon (`anchor`: the icon, CSS px of the window); again: closes it. */
  openPopup(browserId: BrowserId, id: ExtensionId, anchor: Rect): Promise<void>
  /** Closes the popup open (a Renshi menu or dialog opened: two things never fight for the same place). */
  closePopup(): void
  /**
   * The store's "Add to Chrome" questions still waiting for an answer (`consent` events main holds): a window showing
   * their browser asks them, so one pressed while its session was not on screen is asked when it is.
   */
  consents(): Promise<{ browserId: BrowserId; prepared: PreparedExtension }[]>
  /**
   * Opens the extension's options page in a tab: of `browserId` when given, else of a browser on the identity in the
   * session on screen (one no chat drives, else a new one: Settings). The browser it opened in.
   */
  openOptions(identity: string, id: ExtensionId, browserId?: BrowserId): Promise<BrowserId>
}

export interface BrowserExtensionsEvents {
  /** The identity's extensions changed (added, removed, loaded, an update waiting): lists read them again. */
  changed: { identity: string }
  /** The store's "Add to Chrome" was pressed in a browser on an identity: the question to ask there (2b, 2f). */
  consent: { browserId: BrowserId; prepared: PreparedExtension }
  progress: ExtensionProgress
  /** "Add to Chrome" in a Private browser: it has no extensions (6b). `url`: the store page, to open on an identity. */
  privateStore: { browserId: BrowserId; url: string }
}

export const browserExtensionsContract = defineContract<BrowserExtensionsCalls, BrowserExtensionsEvents>('browserExtensions', {
  calls: {
    list: 'invoke',
    prepare: 'invoke',
    install: 'invoke',
    cancel: 'invoke',
    remove: 'invoke',
    reload: 'invoke',
    checkUpdate: 'invoke',
    review: 'invoke',
    openPopup: 'invoke',
    closePopup: 'send',
    consents: 'invoke',
    openOptions: 'invoke'
  },
  events: { changed: true, consent: true, progress: true, privateStore: true }
})

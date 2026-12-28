import { randomUUID } from 'node:crypto'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { isWebUrl } from '../../../shared/core/links'
import { browserLabel, cleanBrowserName, nextOrdinal, sameKind, type BrowserKind, type LinkBrowser, type SessionBrowser } from '../shared'
import type { ChatBrowsers } from './chat-browsers'
import type { BrowserSettings } from './identities/types'
import type { WorkspaceBrowser } from './workspace-browser'

/** What a session's browsers need from the session (sessions/session.ts builds it). */
export interface SessionBrowsersHost {
  /** The session's meta: its browsers (`meta.browsers`, saved with it) and its chats' metas. */
  readonly meta: { browsers?: SessionBrowser[]; readonly chats: { browserPartition?: string }[]; readonly startUrl?: string }
  /** An open chat's side of the browsers (undefined: closed or unknown). */
  chat(id: ChatId): ChatBrowsers | undefined
  /** The identities, as the settings hold them now. */
  settings(): BrowserSettings
  /** A browser opened on an identity: its "last used" moves (an `identity.used` settings action). */
  identityUsed(id: string): void
  /** Telemetry: `browser_opened`. */
  opened(by: 'agent' | 'user', kind: BrowserKind): void
  /** A browser for this record (its pages open on first use). */
  create(meta: SessionBrowser): WorkspaceBrowser
  /** A browser closed: what the session's captures and downloads hold for it goes (`unwatch`: no browser left on its partition). */
  closed(id: BrowserId, partition: string, unwatch: boolean): void
  /** Drops a partition's stored data (a private browser, or a legacy one the user closed). */
  clearStorage(partition: string): void
  /** The browsers changed: saved without bumping the session, and the renderer told. */
  changed(): void
}

/**
 * A session's browsers (`session.browsers`): the tabs of its workspace, each private, on an identity, or a chat's own
 * from before session browsers (legacy). The user opens, names, hands over and closes them; at most one chat drives
 * each (two chats never drive one browser), and a driver's agent acting in one keeps it from being taken.
 */
export class SessionBrowsers {
  private browsers = new Map<BrowserId, WorkspaceBrowser>()

  constructor(private host: SessionBrowsersHost) {}

  /**
   * On load, once the chats are: private browsers went with their in-memory storage, an identity browser goes with its
   * identity, and a legacy browser only lives while its chat is open; a browser its opener's chat no longer drives is
   * the user's; every open chat with a partition from before session browsers gets that browser back, driven by it.
   */
  load() {
    const { host } = this
    const open = (id?: ChatId) => !!id && !!host.chat(id)
    const identities = new Set(host.settings().browserIdentities.map((i) => i.id))
    host.meta.browsers = (host.meta.browsers ?? []).filter((b) =>
      b.legacyPartition ? open(b.driver) : b.kind === 'identity' && identities.has(b.identity ?? '')
    )
    for (const meta of host.meta.browsers) {
      if (!open(meta.driver)) delete meta.driver
      // A sign-in hand-off lives while the chat that asked is open.
      if (meta.handOff && !open(meta.handOff.chat)) delete meta.handOff
      // Saved before a take-back made a browser the user's: one its opener no longer drives is theirs.
      if (meta.openedBy !== 'user' && meta.openedBy !== meta.driver) meta.openedBy = 'user'
      this.browsers.set(meta.id, host.create(meta))
    }
  }

  /** Its browsers in tab order. */
  list(): WorkspaceBrowser[] {
    return (this.host.meta.browsers ?? []).flatMap((b) => this.browsers.get(b.id) ?? [])
  }

  get(id: BrowserId): WorkspaceBrowser | undefined {
    return this.browsers.get(id)
  }

  has(id: BrowserId): boolean {
    return this.browsers.has(id)
  }

  /** An open chat's side of the browsers (whose a browser is: "chat 2's"). */
  chat(id: ChatId): ChatBrowsers | undefined {
    return this.host.chat(id)
  }

  /** The browsers a chat drives, in tab order. */
  drivenBy(chatId: ChatId): WorkspaceBrowser[] {
    return this.list().filter((b) => b.driver === chatId)
  }

  /** A chat's own browser from before session browsers: on its kept partition, driven by it, labelled Private. */
  adoptLegacy(chat: ChatBrowsers) {
    const partition = chat.legacyPartition
    if (!partition || !chat.hasBrowser || this.host.meta.browsers?.some((b) => b.legacyPartition === partition)) return
    this.add({ kind: 'private', legacyPartition: partition, driver: chat.chatId, openedBy: chat.chatId })
  }

  private add(spec: Pick<SessionBrowser, 'kind' | 'identity' | 'legacyPartition' | 'driver' | 'openedBy'>): WorkspaceBrowser {
    const browsers = (this.host.meta.browsers ??= [])
    const meta: SessionBrowser = { id: randomUUID() as BrowserId, ordinal: nextOrdinal(browsers, spec), createdAt: Date.now(), ...spec }
    if (!meta.identity) delete meta.identity
    if (!meta.legacyPartition) delete meta.legacyPartition
    if (!meta.driver) delete meta.driver
    browsers.push(meta)
    const browser = this.host.create(meta)
    this.browsers.set(meta.id, browser)
    return browser
  }

  /**
   * Opens a browser, last among the browsers, on `url` or the environment's: the user's own (`driver` unset), or one a
   * chat's agent opened for itself (it drives it, and it becomes its current one). `numbered`: a `name` the session has
   * already gets the next free number ("Tidemail 2", a site view opened again) instead of being refused.
   */
  open(opts: { kind: BrowserKind; identity?: string; driver?: ChatBrowsers; url?: string; name?: string; numbered?: boolean }): WorkspaceBrowser {
    const name = opts.name ? (opts.numbered ? this.numberedName(opts.name) : this.freeName(opts.name)) : ''
    if (opts.kind === 'identity') {
      if (!opts.identity || !this.host.settings().browserIdentities.some((i) => i.id === opts.identity)) throw new Error('That identity no longer exists.')
      this.host.identityUsed(opts.identity)
    }
    const browser = this.add({
      kind: opts.kind,
      identity: opts.kind === 'identity' ? opts.identity : undefined,
      driver: opts.driver?.chatId,
      openedBy: opts.driver?.chatId ?? 'user'
    })
    if (name) browser.meta.name = name
    this.host.opened(opts.driver ? 'agent' : 'user', opts.kind)
    if (opts.driver) opts.driver.setCurrent(browser)
    browser.tabs.open(opts.url?.trim() || this.host.meta.startUrl || 'about:blank')
    this.host.changed()
    return browser
  }

  /**
   * Opens a link the user clicked, on Private or an identity (the project's or not: the user's own choice): a new tab in
   * their browser on it, `prefer` first, else a new browser. Either way nobody drives it, so no agent gets the page or
   * the identity. One a chat drives is passed over, even idle: the tab would come up under its agent, and the agent
   * would see it. A second browser on the identity shares its sign-ins. A legacy browser keeps a chat's old sign-ins: not Private.
   */
  openLink(url: string, on: LinkBrowser, prefer?: BrowserId): WorkspaceBrowser {
    if (!isWebUrl(url)) throw new Error('Only web links can be opened.')
    return this.openPage(url, on, prefer)
  }

  /** As `openLink`, for any address: an extension's page (its options, a tab it opens) on its identity. Main's only. */
  openPage(url: string, on: LinkBrowser, prefer?: BrowserId): WorkspaceBrowser {
    const own = this.list().filter((b) => !b.driver && !b.meta.legacyPartition && sameKind(b.meta, on))
    const browser = own.find((b) => b.id === prefer) ?? own[0]
    if (!browser) return this.open({ ...on, url })
    browser.tabs.open(url)
    return browser
  }

  /** `name` cleaned, when no other browser of the session goes by it (the agent finds browsers by name). */
  private freeName(name: string, except?: BrowserId): string {
    const clean = cleanBrowserName(name)
    const taken = this.list().find((b) => b.id !== except && b.name.toLowerCase() === clean.toLowerCase())
    if (clean && taken) throw new Error(`A browser of this session is already named "${taken.name}".`)
    return clean
  }

  /**
   * `name`, else the first of "name 2", "name 3"… no browser of the session has (each cut to a name's 40 characters).
   * Taken: every browser's name and what its tab shows (an unnamed one's page title), so no two tabs read the same.
   */
  private numberedName(name: string): string {
    const base = name.replace(/\s+/g, ' ').trim().slice(0, 40).trim()
    const settings = this.host.settings()
    const taken = new Set(this.list().flatMap((b) => [b.name, browserLabel(b.meta, b.state(), settings)].map((n) => n.toLowerCase())))
    if (!taken.has(base.toLowerCase())) return base
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`
      const next = `${base.slice(0, 40 - suffix.length).trim()}${suffix}`
      if (!taken.has(next.toLowerCase())) return next
    }
  }

  /** Names a browser ('' : back to its number in its group). */
  rename(id: BrowserId, name: string) {
    const browser = this.require(id)
    const clean = this.freeName(name, id)
    if ((browser.meta.name ?? '') === clean) return
    if (clean) browser.meta.name = clean
    else delete browser.meta.name
    this.host.changed()
  }

  /**
   * Closes a browser: its pages and the agent's connection to it go. A private browser's storage goes with it; a
   * legacy one's too unless `keepStorage` (its chat closing, which brings it back on reopen).
   */
  close(id: BrowserId, opts: { keepStorage?: boolean } = {}) {
    const browser = this.browsers.get(id)
    if (!browser) return
    const { meta } = browser
    const driver = meta.driver ? this.host.chat(meta.driver) : undefined
    this.browsers.delete(id)
    this.host.meta.browsers = (this.host.meta.browsers ?? []).filter((b) => b.id !== id)
    // The session without it goes out first: its panel leaves the screen before the browser's last (empty) state,
    // which would otherwise show the new-tab page and ask main for the history of a browser already gone.
    this.host.changed()
    driver?.closed(browser)
    const partition = browser.partition
    this.tearDown(browser, !this.list().some((b) => b.partition === partition))
    if (meta.legacyPartition && !opts.keepStorage) {
      // Closed for good by the user: its chat no longer brings it back.
      for (const chat of this.host.meta.chats) if (chat.browserPartition === meta.legacyPartition) delete chat.browserPartition
      this.host.clearStorage(partition)
    }
    this.host.changed()
  }

  /**
   * What closing a browser frees, `close`'s and `discard`'s: its pages, what the session and the extensions hold for it
   * (`last`: no other browser of the session is on its partition), a Private one's storage.
   */
  private tearDown(browser: WorkspaceBrowser, last: boolean) {
    browser.dispose()
    this.host.closed(browser.id, browser.partition, last)
    if (browser.meta.kind === 'private' && !browser.meta.legacyPartition) this.host.clearStorage(browser.partition)
  }

  /**
   * Hands a browser to a chat (its agent's browser tools now act on it), or takes it back (`chatId` null). Two chats
   * never drive one browser: giving it to another chat takes it from the one that had it. `quiet`: no note for the agent
   * that lost it (its chat is closing). `requested`: the agent asked for it (switch_browser), no note either.
   */
  setDriver(id: BrowserId, chatId: ChatId | null, opts: { quiet?: boolean; requested?: boolean } = {}) {
    const browser = this.browsers.get(id)
    if (!browser) throw new Error('That browser is closed.')
    const next = chatId ? this.host.chat(chatId) : undefined
    if (chatId && !next) throw new Error('That chat is closed.')
    if (next && !next.hasBrowser) throw new Error(`Chat ${next.slot} runs without a profile and has no browser tools.`)
    const before = browser.driver ? this.host.chat(browser.driver) : undefined
    if (before === next) return
    if (before?.running && browser.agentActive) throw new Error(`Chat ${before.slot}'s agent is using ${browser.name}. Stop it first.`)
    if (next) browser.meta.driver = next.chatId
    else delete browser.meta.driver
    browser.driverChanged()
    // Taken from the chat whose agent opened it: the user's from now on, whoever drives it next (Give to chat holds).
    if (browser.meta.openedBy !== 'user' && browser.meta.openedBy !== next?.chatId) browser.meta.openedBy = 'user'
    const handOff = browser.meta.handOff
    // The user takes the browser to sign in, as the chat asked (5c → 5d): its card now offers "Give back and go on".
    const signingIn = handOff && !next && !opts.quiet && before?.chatId === handOff.chat ? before : undefined
    if (handOff && signingIn) {
      handOff.taken = true
      signingIn.handOffTaken()
    } else if (handOff && (next ? next.chatId !== handOff.chat : opts.quiet)) {
      // Given to another chat, or its chat let go of it (closing): the hand-off is over.
      delete browser.meta.handOff
    }
    if (before && !opts.quiet) before.taken(browser)
    else if (before) before.closed(browser)
    if (next && !opts.requested) next.given(browser)
    this.host.changed()
  }

  /**
   * A chat's agent stopped at a sign-in and asks the user to do it (`ask_user_to_sign_in`, 5c): the browser it drives
   * gets `handOff`, which its chat's composer shows as a card (Take back, then "Give back and go on").
   */
  askSignIn(id: BrowserId, chatId: ChatId, site?: string) {
    const browser = this.require(id)
    if (browser.driver !== chatId) throw new Error(`${browser.name} is not this chat's browser.`)
    browser.meta.handOff = { chat: chatId, ...(site && { site }) }
    this.host.changed()
  }

  /**
   * The sign-in hand-off's card is done (`SessionBrowser.handOff`). `goOn` ("Give back and go on", 5d → 5e): the
   * browser goes back to the chat that asked, which is sent "Signed in to ‹site› in ‹identity›. Go on."; else (×) the
   * card goes and the browser stays as it is.
   */
  handOffDone(id: BrowserId, goOn: boolean) {
    const browser = this.require(id)
    const handOff = browser.meta.handOff
    if (!handOff) return
    const chat = goOn ? this.host.chat(handOff.chat) : undefined
    if (goOn && !chat) throw new Error('The chat that asked is closed.')
    if (chat && browser.driver && browser.driver !== chat.chatId) {
      const other = this.host.chat(browser.driver)
      throw new Error(`${other ? `Chat ${other.slot}` : 'Another chat'} controls ${browser.name} now. Take it back first.`)
    }
    delete browser.meta.handOff
    if (chat) {
      // Asked for by the chat itself (`requested`): no "the user gave you" note, the message says it.
      if (browser.driver !== chat.chatId) this.setDriver(id, chat.chatId, { requested: true })
      chat.signedIn(browser, handOff.site)
    }
    this.host.changed()
  }

  /** Identity browsers whose identity was deleted go (their storage is the manager's to clear). */
  closeOrphans(identities: Set<string>) {
    for (const browser of this.list()) {
      if (browser.meta.kind === 'identity' && !identities.has(browser.meta.identity ?? '')) this.close(browser.id)
    }
  }

  /** Something about the environment's HTTP sign-ins changed: every browser forgets the credentials it answered with. */
  syncSignIns() {
    for (const browser of this.browsers.values()) browser.syncSignIns()
  }

  /** The settings changed: every open browser follows its identity's page settings. */
  syncPageSettings() {
    for (const browser of this.browsers.values()) browser.syncPageSettings()
  }

  /** One of its browsers; throws once it is closed. */
  require(id: BrowserId): WorkspaceBrowser {
    const browser = this.browsers.get(id)
    if (!browser) throw new Error('That browser is closed.')
    return browser
  }

  /**
   * A draft session is dropped (`SessionDrafts.discard`): every browser closes as `close` closes one (what the session
   * and the extensions hold for it goes, a Private one's storage with it), but nothing is saved or told about a session
   * that is gone.
   */
  discard() {
    for (const browser of this.browsers.values()) this.tearDown(browser, true)
    this.browsers.clear()
  }

  /** The session is deleted or the app quits: every page goes (storage is the caller's business). */
  dispose() {
    for (const browser of this.browsers.values()) browser.dispose()
    this.browsers.clear()
  }
}

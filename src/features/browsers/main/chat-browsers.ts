import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import type { AgentQuestion, PermissionMode } from '../../../shared/core/agents'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { BROWSER_NAME, untrusted } from '../../../shared/core/untrusted'
import { browserBaseName } from '../shared'
import { AgentBrowsers } from './agent-browsers'
import type { BrowserController } from './browser'
import type { ExtensionAsksDeps } from './extension-asks'
import { identityGiven } from './identities/settings'
import type { BrowserSettings } from './identities/types'
import type { BrowserTarget } from './playwright'
import type { SessionBrowsers } from './session-browsers'
import type { WorkspaceBrowser } from './workspace-browser'

/** How long the agent counts as using the browser after its last browser tool call. */
export const BROWSER_QUIET_MS = 30_000

/** What a chat's browsers need from the chat (chat.ts builds it). */
export interface ChatBrowsersHost {
  readonly chatId: ChatId
  /** Its badge number ("chat 2"). */
  slot(): number
  /** Its agent has the browser tools: it has a profile (not "No profile"). */
  hasBrowser(): boolean
  /** Its agent is working (a turn is running). */
  running(): boolean
  /** Its own browser's partition from before session browsers, if it had one. */
  legacyPartition(): string | undefined
  /** The session's browsers. */
  session(): SessionBrowsers
  /** The session's project and start page (the agent's identities, the ask's "Signed in on …"). */
  project(): string
  startUrl(): string | undefined
  permissionMode(): PermissionMode
  settings(): BrowserSettings
  /** Asks the user in the composer's card (`canAlwaysAllow`: offers "Allow for this chat"). */
  requestPermission(toolName: string, input: unknown, canAlwaysAllow: boolean, signal: AbortSignal): Promise<'allow' | 'always' | 'deny'>
  /** Its agent's connections to the app's servers are dropped (it let go of its browsers). */
  closeTools(): void
  /** Its agent saved a file it named with the browser tools (a change to the session's folder, as an edit is). */
  agentWrote(): void
  /** A Playwright MCP server whose calls act on `target` (PlaywrightBridge.createServer, with the session's secrets). */
  createServer(target: BrowserTarget): Promise<Server>
  /** The window's extensions, as an agent's ask reaches them (`extensionAsksOf`); null while there is no window. */
  extensions(): ExtensionAsksDeps | null
  /**
   * Asks `questions` in the composer's card drawn from `input` (`Chat.askQuestions` with a card): one list of labels per
   * question, null when skipped or aborted. Never answered by Renshi, whatever the permission mode.
   */
  askCard(toolName: string, input: unknown, questions: AgentQuestion[], signal: AbortSignal): Promise<string[][] | null>
  /** Sends the chat a message as the user's ("Signed in to github.com in Work. Go on."), queued while its agent works. */
  sendAsUser(text: string): Promise<void>
  /** Telemetry: `sign_in_hand_off`. */
  signInHandOff(step: 'asked' | 'taken' | 'given_back'): void
}

/**
 * A chat's side of the session's browsers (`chat.browsers`): the ones it drives, the current one (what its agent's
 * browser tools act on), the agent's use of it (the page's glow), and what the agent hears about browsers handed to it
 * or taken back since its last message.
 */
export class ChatBrowsers {
  /** The browser the agent's browser tools act on (one this chat drives). */
  private currentId: BrowserId | null = null
  /** Browsers handed to or taken from the chat since its last message, told to the agent with the next one. */
  private notes: string[] = []
  /** Why its current browser went (the user took it back, or its identity left the project): the agent's next browser call is told so instead of running. */
  private lost: string | null = null
  /** Browser tool calls in flight, the timer that ends the agent's browser use after a quiet spell, and the browser it acts in. */
  private calls = 0
  private quiet: NodeJS.Timeout | null = null
  private agentBrowser: WorkspaceBrowser | null = null
  /** list_browsers, open_browser, rename_browser, switch_browser, close_browser. */
  readonly agent: AgentBrowsers

  constructor(private host: ChatBrowsersHost) {
    this.agent = new AgentBrowsers(this, host)
  }

  get chatId(): ChatId {
    return this.host.chatId
  }

  get slot(): number {
    return this.host.slot()
  }

  get hasBrowser(): boolean {
    return this.host.hasBrowser()
  }

  get running(): boolean {
    return this.host.running()
  }

  get legacyPartition(): string | undefined {
    return this.host.legacyPartition()
  }

  /** The browsers the chat drives, in tab order. */
  driven(): WorkspaceBrowser[] {
    return this.host.session().drivenBy(this.chatId)
  }

  /**
   * The browser its agent's tools act on: the current one while the chat still drives it, else the first it drives.
   * A browser its agent opened on an identity the project no longer has goes back to the user first.
   */
  current(): WorkspaceBrowser | undefined {
    this.dropUngiven()
    const current = this.currentId ? this.host.session().get(this.currentId) : undefined
    if (current?.driver === this.chatId) return current
    const first = this.driven()[0]
    this.currentId = first?.id ?? null
    return first
  }

  /**
   * The browsers its agent opened on an identity taken from the project since: handed back to the user (still open,
   * signed in), so the agent no longer acts as that identity. One the user gave the chat stays (Give to chat).
   */
  private dropUngiven() {
    const settings = this.host.settings()
    const project = this.host.project()
    for (const browser of this.driven()) {
      const { kind, identity, openedBy } = browser.meta
      if (kind !== 'identity' || openedBy !== this.chatId || identityGiven(settings, project, identity)) continue
      const wasCurrent = this.currentId === browser.id
      if (this.agentBrowser === browser) {
        browser.setAgent(false)
        this.agentBrowser = null
      }
      this.host.session().setDriver(browser.id, null, { quiet: true })
      const why = `The user took ${browserBaseName(browser.meta, settings)} away from this project: the browser "${browser.name}" went back to them.`
      if (wasCurrent) this.lost = `${why} That call did not run. Your next browser call opens a private browser for you (or call list_browsers / open_browser to choose one).`
      else this.notes.push(`${why} You no longer drive it.`)
    }
  }

  /** Makes a browser this chat drives the current one. */
  setCurrent(browser: WorkspaceBrowser) {
    if (browser.driver !== this.chatId) throw new Error(`${browser.name} is not this chat's browser.`)
    if (this.agentBrowser && this.agentBrowser !== browser) {
      this.agentBrowser.setAgent(false)
      this.agentBrowser = null
    }
    this.currentId = browser.id
  }

  /**
   * The browser the agent's next browser call acts on, opening a private one when the chat drives none (so "open the
   * page" just works). Once after the user took the current one back, the call is refused instead.
   */
  forAgent(): WorkspaceBrowser {
    const current = this.current()
    if (this.lost) {
      const why = this.lost
      this.lost = null
      throw new Error(why)
    }
    const browser = current ?? this.host.session().open({ kind: 'private', driver: this })
    this.currentId = browser.id
    if (this.calls > 0 && this.agentBrowser !== browser) {
      this.agentBrowser?.setAgent(false)
      this.agentBrowser = browser
      browser.setAgent(true)
    }
    return browser
  }

  /** The active page of the current browser (opened if needed): the agent's browser actions and the start page. */
  page(): BrowserController {
    return this.forAgent().current()
  }

  /** The active page of the current browser, if the chat has one (never opens a browser). */
  currentPage(): BrowserController | undefined {
    return this.current()?.tabsIfOpen?.active ?? undefined
  }

  /** A browser's name in the agent's notes, fenced: a view's is its page's title, any page may have written it. */
  private static named(browser: WorkspaceBrowser): string {
    return untrusted(BROWSER_NAME, browser.name)
  }

  /** A browser was handed to this chat (or by an agent request the user allowed): it becomes current; the agent hears it. */
  given(browser: WorkspaceBrowser) {
    this.currentId = browser.id
    // A browser taken back earlier no longer needs saying: this one is current now.
    this.lost = null
    this.notes.push(`The user gave you the browser ${ChatBrowsers.named(browser)}: your browser tools now act on it.`)
  }

  /** The user took a browser back from this chat. */
  taken(browser: WorkspaceBrowser) {
    if (this.agentBrowser === browser) {
      browser.setAgent(false)
      this.agentBrowser = null
    }
    this.notes.push(takenNote(browser))
    if (this.currentId === browser.id) {
      this.currentId = null
      this.lost = `The user took back the browser "${browser.name}": that call did not run. Your next browser call opens a private browser for you (or call list_browsers / open_browser to choose one).`
    }
  }

  /** The user took the browser this chat's agent handed over at a sign-in (`SessionBrowser.handOff`, 5d). */
  handOffTaken() {
    this.host.signInHandOff('taken')
  }

  /**
   * The user signed in and gave the browser back with "Give back and go on" (5e): it is current again, nothing about
   * its taking is left to say, and the chat is sent "Signed in to ‹site› in ‹identity›. Go on." as the user's message.
   */
  signedIn(browser: WorkspaceBrowser, site?: string) {
    this.currentId = browser.id
    this.lost = null
    const note = takenNote(browser)
    this.notes = this.notes.filter((n) => n !== note)
    this.host.signInHandOff('given_back')
    const where = browser.meta.kind === 'identity' ? browserBaseName(browser.meta, this.host.settings()) : `the browser "${browser.name}"`
    void this.host.sendAsUser(`Signed in${site ? ` to ${site}` : ''} in ${where}. Go on.`).catch(() => {})
  }

  /** A browser it drove was closed (by the user or the session): nothing to tell, the next call opens another. */
  closed(browser: WorkspaceBrowser) {
    if (this.agentBrowser === browser) this.agentBrowser = null
    if (this.currentId === browser.id) this.currentId = null
  }

  /** Lets go of every browser it drives: the ones its agent opened close, the ones the user handed over go back to the user. */
  release() {
    this.host.closeTools()
    // Not stopUsing: there is no "agent stopped" state to report for browsers that go.
    if (this.quiet) clearTimeout(this.quiet)
    this.quiet = null
    this.calls = 0
    this.agentBrowser?.setAgent(false)
    this.agentBrowser = null
    const session = this.host.session()
    for (const browser of this.driven()) {
      if (browser.meta.openedBy === this.chatId) session.close(browser.id, { keepStorage: !!browser.meta.legacyPartition })
      else session.setDriver(browser.id, null, { quiet: true })
    }
    this.currentId = null
  }

  /** A new Playwright MCP server for this chat: its calls act on the chat's current browser (see PlaywrightBridge.createServer). */
  createServer() {
    const target: BrowserTarget = {
      current: () => {
        const browser = this.forAgent()
        return { id: browser.id, tabs: browser.sessionTabs() }
      },
      alive: (id) => this.host.session().has(id as BrowserId),
      wrote: () => this.host.agentWrote()
    }
    return this.host.createServer(target)
  }

  /** A browser tool call started: the user sees the agent in the browser. Call the result when it ends. */
  using(): () => void {
    this.calls++
    if (this.quiet) clearTimeout(this.quiet)
    this.quiet = null
    // The browser the call acts on lights up when the call resolves it (forAgent); one already in use stays lit.
    const current = this.current()
    if (current) {
      if (this.agentBrowser && this.agentBrowser !== current) this.agentBrowser.setAgent(false)
      this.agentBrowser = current
      current.setAgent(true)
    }
    let ended = false
    return () => {
      if (ended) return
      ended = true
      this.calls = Math.max(0, this.calls - 1)
      if (this.calls > 0) return
      if (!this.host.running()) return this.stopUsing()
      // Thinking between two actions is still using the browser: only a long pause (or the turn's end) is not.
      this.quiet = setTimeout(() => this.stopUsing(), BROWSER_QUIET_MS)
    }
  }

  /** The turn ended (or the chat goes): the agent no longer acts in a browser. */
  stopUsing() {
    if (this.quiet) clearTimeout(this.quiet)
    this.quiet = null
    this.agentBrowser?.setAgent(false)
    this.agentBrowser = null
  }

  /** Opens `url` in the current browser when it shows nothing yet (the settings tools' set_environment). */
  navigateIfBlank(url: string) {
    // Only a browser the chat already has (set_environment runs in any chat, with or without the browser tools).
    const page = this.currentPage()
    const current = page?.state().url
    if (page && (!current || current === 'about:blank')) void page.navigate(url).catch(() => {})
  }

  /** Browsers handed to or taken from the chat since its last message (the agent cannot tell otherwise); emptied. */
  note(): string {
    return this.notes.splice(0).join('\n')
  }
}

/** What the agent hears of a browser the user took back (its name fenced, as in `ChatBrowsers.named`). */
const takenNote = (browser: WorkspaceBrowser) =>
  `The user took back the browser ${untrusted(BROWSER_NAME, browser.name)}: you no longer drive it.`

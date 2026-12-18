import { BROWSER_NAME, untrusted } from '../../../shared/core/untrusted'
import { browserBaseName } from '../shared'
import type { ChatBrowsers, ChatBrowsersHost } from './chat-browsers'
import { requestBrowserExtension, type ExtensionRequest } from './extension-asks'
import { identityGiven, projectIdentities } from './identities/settings'
import type { WorkspaceBrowser } from './workspace-browser'

/** The approval prompt's input for the browser tools: one plain line, like the settings tools' `change`. */
export interface BrowserRequest {
  change: string
  detail?: string
}

/**
 * The agent's side of the session's browsers (list_browsers, open_browser, switch_browser, close_browser on the `qa`
 * server): it sees and opens, without asking, the identities given to the project, and no other (hidden and refused,
 * their open browsers too, unless the user gives one to the chat); it only takes one of the user's browsers with their
 * approval, never another chat's, and only closes the ones it opened.
 */
export class AgentBrowsers {
  constructor(
    private chat: ChatBrowsers,
    private chatHost: Pick<
      ChatBrowsersHost,
      'session' | 'project' | 'startUrl' | 'permissionMode' | 'settings' | 'requestPermission' | 'extensions' | 'askCard' | 'signInHandOff'
    >
  ) {}

  private get session() {
    return this.chatHost.session()
  }

  /** The identity is given to the project. */
  private given(identityId: string | undefined): boolean {
    return identityGiven(this.chatHost.settings(), this.chatHost.project(), identityId)
  }

  /**
   * A browser on an identity the project does not have does not exist for these tools (the user may still give one to
   * the chat). Checked on every call: an identity taken from the project leaves its open browsers to the user.
   */
  private visible(browser: WorkspaceBrowser): boolean {
    return browser.meta.kind !== 'identity' || this.given(browser.meta.identity)
  }

  private browsers(): WorkspaceBrowser[] {
    return this.session.list().filter((b) => this.visible(b))
  }

  /** A browser by its id or name ("Private 2"), among those the agent can see. */
  private find(which: string): WorkspaceBrowser | undefined {
    const wanted = which.trim().toLowerCase()
    return this.browsers().find((b) => b.id === which.trim() || b.name.toLowerCase() === wanted)
  }

  private whose(browser: WorkspaceBrowser): string {
    if (browser.driver === this.chat.chatId) return 'yours'
    if (!browser.driver) return "the user's"
    const other = this.session.chat(browser.driver)
    return other ? `chat ${other.slot}'s` : "another chat's"
  }

  /** "private", or its identity's name. */
  private kindLabel(browser: WorkspaceBrowser): string {
    return browser.meta.kind === 'identity' ? browserBaseName(browser.meta, this.chatHost.settings()) : 'private'
  }

  private host(): string {
    try {
      const startUrl = this.chatHost.startUrl()
      return startUrl ? new URL(startUrl).host : ''
    } catch {
      return ''
    }
  }

  /** Asks the user; true when they allow. Bypass chats are not asked. */
  private async ask(tool: string, request: BrowserRequest, signal: AbortSignal): Promise<boolean> {
    if (this.chatHost.permissionMode() === 'bypass') return true
    const decision = await this.chatHost.requestPermission(`mcp__qa__${tool}`, request, false, signal)
    return decision !== 'deny'
  }

  /** list_browsers: the session's browsers, then the kinds the agent can open. */
  list(): string {
    const current = this.chat.current()
    const lines = ['Browsers in this session:']
    const browsers = this.browsers()
    if (!browsers.length) lines.push('- None open. Your first browser call opens a private one, or call open_browser.')
    for (const b of browsers) {
      const page = b.tabsIfOpen?.active?.state()
      const where = page?.url ? ` On ${page.url}${page.title ? ` ("${page.title}")` : ''}.` : ''
      lines.push(`- "${b.name}" (id ${b.id}, ${this.kindLabel(b)}): ${this.whose(b)}${b === current ? ', your current browser' : ''}.${where}`)
    }
    lines.push('', 'Kinds you can open with open_browser:')
    lines.push('- private: blank, nothing saved, discarded on close.')
    for (const i of projectIdentities(this.chatHost.settings(), this.chatHost.project())) {
      lines.push(`- ${i.name}: kept sign-ins.${i.description ? ` ${i.description}` : ''}`)
    }
    return lines.join('\n')
  }

  /** open_browser: a private browser or one on an identity, for this chat, made current. */
  open(kind: string, url: string | undefined, name: string | undefined): string {
    const wanted = kind.trim().toLowerCase()
    if (wanted === 'private') {
      const browser = this.session.open({ kind: 'private', driver: this.chat, url, name })
      return `Opened "${browser.name}" (private, id ${browser.id}): your browser tools now act on it.`
    }
    const identity = this.chatHost.settings().browserIdentities.find((i) => i.name.toLowerCase() === wanted)
    if (!identity || !this.given(identity.id)) {
      throw new Error(`No browser kind "${kind}" for this project. Call list_browsers for the kinds you can open; use private for a blank one.`)
    }
    const browser = this.session.open({ kind: 'identity', identity: identity.id, driver: this.chat, url, name })
    return `Opened "${browser.name}" (identity ${identity.name}, id ${browser.id}): your browser tools now act on it. It keeps its sign-ins: if it shows a sign-in page, sign in with the project's variables or ask the user.`
  }

  /** switch_browser: another browser becomes current; one of the user's only with their approval, another chat's never. */
  async switch(which: string, signal: AbortSignal): Promise<string> {
    const browser = this.find(which)
    if (!browser) throw new Error(`No browser "${which}". Call list_browsers.`)
    if (browser.driver === this.chat.chatId) {
      this.chat.setCurrent(browser)
      return `Your browser tools now act on "${browser.name}".`
    }
    if (browser.driver) {
      throw new Error(`"${browser.name}" is ${this.whose(browser)}: two chats never drive one browser. Open your own with open_browser (the same identity shares its sign-ins).`)
    }
    if (!(await this.ask('switch_browser', { change: `Let chat ${this.chat.slot} use ${browser.name}` }, signal))) {
      throw new Error(`The user keeps "${browser.name}". Open your own with open_browser.`)
    }
    this.session.setDriver(browser.id, this.chat.chatId, { requested: true })
    this.chat.setCurrent(browser)
    return `The user let you use "${browser.name}": your browser tools now act on it. It goes back to them when this chat closes.`
  }

  /** rename_browser: names one of this chat's browsers (what it is for), as the user sees it in the workspace. */
  rename(which: string, name: string): string {
    const browser = this.find(which)
    if (!browser) throw new Error(`No browser "${which}". Call list_browsers.`)
    if (browser.driver !== this.chat.chatId) throw new Error(`"${browser.name}" is ${this.whose(browser)}: you only name your own browsers.`)
    const before = browser.name
    this.session.rename(browser.id, name)
    return name.trim() ? `"${before}" is now named "${browser.name}".` : `"${before}" has no name now: it goes by "${browser.name}".`
  }

  /** close_browser: only a browser this chat's agent opened. */
  close(which: string): string {
    const browser = this.find(which)
    if (!browser) throw new Error(`No browser "${which}". Call list_browsers.`)
    if (browser.meta.openedBy !== this.chat.chatId) {
      throw new Error(`"${browser.name}" is not one you opened: ${browser.driver === this.chat.chatId ? 'the user gave it to you; leave it open' : `it is ${this.whose(browser)}`}.`)
    }
    this.session.close(browser.id, { keepStorage: !!browser.meta.legacyPartition })
    return `Closed "${browser.name}".`
  }

  /**
   * request_browser_extension: asks the user to add a store extension to one of the project's identities, or to let
   * agents use one already there (`extension-asks.ts`). Only the user's answer in the card changes anything.
   */
  requestExtension(request: ExtensionRequest, signal: AbortSignal): Promise<string> {
    const host = this.chatHost
    return requestBrowserExtension(
      {
        settings: () => host.settings(),
        project: () => host.project(),
        extensions: () => host.extensions(),
        askCard: async (input, question, signal) => (await host.askCard('mcp__qa__request_browser_extension', input, [question], signal))?.[0]?.[0] ?? null
      },
      request,
      signal
    )
  }

  /**
   * ask_user_to_sign_in: the agent stopped at a sign-in in its current browser and hands it to the user (5c). Returns at
   * once: the card in the chat's composer lets the user take the browser, sign in and give it back, which sends the
   * chat "Signed in … Go on." No call is held open meanwhile.
   */
  askSignIn(site: string | undefined): string {
    const browser = this.chat.current()
    if (!browser) throw new Error('You have no browser to hand over. Open the sign-in page in one first (open_browser, or any browser tool).')
    const host = siteHost(site) ?? siteHost(browser.tabsIfOpen?.active?.state().url)
    this.session.askSignIn(browser.id, this.chat.chatId, host)
    this.chatHost.signInHandOff('asked')
    return `Asked: the user sees a card in this chat to take ${untrusted(BROWSER_NAME, browser.name)} back, sign in${host ? ` to ${host}` : ''} and give it back. End your turn now with one short sentence saying what to sign in to and why. Make no other browser call: when they are done, their next message says "Signed in … Go on.", and the browser is yours again.`
  }
}

/** The host a site or address names ("github.com"), or undefined: what the hand-off card shows, never a path or query. */
function siteHost(site: string | undefined): string | undefined {
  const text = site?.trim()
  if (!text) return undefined
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return url.hostname || undefined
  } catch {
    return undefined
  }
}

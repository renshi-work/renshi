import { browserBaseName, type IdentityAccess } from '../shared'
import type { ChatBrowsers, ChatBrowsersHost } from './chat-browsers'
import { projectIdentities } from './identities/settings'
import type { WorkspaceBrowser } from './workspace-browser'

/** The approval prompt's input for the browser tools: one plain line, like the settings tools' `change`. */
export interface BrowserRequest {
  change: string
  detail?: string
}

/**
 * The agent's side of the session's browsers (list_browsers, open_browser, switch_browser, close_browser on the `qa`
 * server): what it may see and open follows each identity's agent access in the project (allow, ask once per chat,
 * never: hidden and refused); it only takes one of the user's browsers with their approval, never another chat's, and
 * only closes the ones it opened.
 */
export class AgentBrowsers {
  /** Identities the user allowed for the rest of this chat ("Allow for this chat"). */
  private allowed = new Set<string>()

  constructor(
    private chat: ChatBrowsers,
    private chatHost: Pick<ChatBrowsersHost, 'session' | 'project' | 'startUrl' | 'permissionMode' | 'settings' | 'requestPermission'>
  ) {}

  private get session() {
    return this.chatHost.session()
  }

  /** The project's agent access to an identity; undefined when the project does not use it. */
  private access(identityId: string | undefined): IdentityAccess | undefined {
    return projectIdentities(this.chatHost.settings(), this.chatHost.project()).find((i) => i.identity === identityId)?.agentAccess
  }

  /** Never identities and their browsers do not exist for the agent. */
  private visible(browser: WorkspaceBrowser): boolean {
    return browser.meta.kind !== 'identity' || this.access(browser.meta.identity) !== 'never'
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

  /** Asks the user; true when they allow. Bypass chats are not asked. `rememberIdentity`: "Allow for this chat" covers it from then on. */
  private async ask(tool: string, request: BrowserRequest, signal: AbortSignal, rememberIdentity?: string): Promise<boolean> {
    if (this.chatHost.permissionMode() === 'bypass') return true
    const decision = await this.chatHost.requestPermission(`mcp__qa__${tool}`, request, !!rememberIdentity, signal)
    if (decision === 'always' && rememberIdentity) this.allowed.add(rememberIdentity)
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
      if (i.agentAccess === 'never') continue
      const asks = i.agentAccess === 'ask' && !this.allowed.has(i.identity) && this.chatHost.permissionMode() !== 'bypass'
      lines.push(`- ${i.name}: kept sign-ins${asks ? ', the user is asked first' : ''}.${i.description ? ` ${i.description}` : ''}`)
    }
    return lines.join('\n')
  }

  /** open_browser: a private browser or one on an identity, for this chat, made current. */
  async open(kind: string, url: string | undefined, name: string | undefined, signal: AbortSignal): Promise<string> {
    const wanted = kind.trim().toLowerCase()
    if (wanted === 'private') {
      const browser = this.session.open({ kind: 'private', driver: this.chat, url, name })
      return `Opened "${browser.name}" (private, id ${browser.id}): your browser tools now act on it.`
    }
    const identity = this.chatHost.settings().browserIdentities.find((i) => i.name.toLowerCase() === wanted)
    const access = this.access(identity?.id)
    if (!identity || !access || access === 'never') {
      throw new Error(`No browser kind "${kind}" for this project. Call list_browsers for the kinds you can open; use private for a blank one.`)
    }
    if (access === 'ask' && !this.allowed.has(identity.id)) {
      const host = this.host()
      const allowed = await this.ask(
        'open_browser',
        { change: `Open a browser as ${identity.name}`, ...(host && { detail: `Signed in on ${host}` }) },
        signal,
        identity.id
      )
      if (!allowed) {
        throw new Error(`The user declined. Use a private browser and sign in with the project's variables, or ask the user to sign in as ${identity.name}.`)
      }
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
}

import type { ProviderId } from '../../../shared/core/agents'
import type { AgentProfile } from '../../../shared/core/profiles'
import { isWebUrl } from '../../../shared/core/links'
import { errorMessage } from '../../../shared/core/errors'
import { shellInvocation } from '../../../main/platform'
import { AGENT_NAMES } from '../../agents/shared'
import type { ReportedServer, Runner } from '../../agents/main'
import type { ChatApp } from '../../apps/main'
import type { ChatMcpServers as ChatMcpServersList, McpServerRow } from '../shared'
import { configuredServers, fileSecrets, serverFile, serversDigest, type ConfigScope, type FileServer } from './config'
import { mcpRows, secretsOf, type Connectors } from './rows'
import { cleanError } from './scrub'

/** What one chat gives its list: its agent, its folder, its apps. */
export interface ChatMcpHost {
  provider(): ProviderId
  profile(): AgentProfile
  /** The environment the agent runs with: it may say where its files are. */
  env(): Record<string, string | undefined>
  /** The session's folder, and the project's main checkout. */
  cwd(): string
  project(): string
  runner(): Pick<Runner, 'checkMcpServers' | 'signInMcpServer'> | null
  /** The connectors the agent's next start gives it. */
  connectors(): Connectors
  /** The installed apps' servers, as this agent has them. */
  apps(): ChatApp[]
  /** The servers in the agent's own file. */
  agentServers(): FileServer[]
  /** Claude Code is signed in with a Claude account: its claude.ai connectors count. */
  claudeAi(): boolean
  /** The agent has work running in the background, which a new process would end. */
  background(): boolean
  /** The session's secret variables' values and the chat's token. */
  secrets(): string[]
  changed(): void
}

/** An error written for the user. Any other that the list makes may hold what it hides (`mcpServersHandlers`). */
export class PlainError extends Error {}

/** Opens things outside Renshi. `file` shows the file in its folder when nothing opens it. */
export interface Opener {
  url(url: string): Promise<void>
  file(path: string): Promise<void>
}

const CLAUDE_AI_CONNECTORS = 'https://claude.ai/customize/connectors'

/** The sign-in command of the agents that have one, shown when the page could not be opened. */
const SIGN_IN_COMMAND: Partial<Record<ProviderId, string>> = { claude: 'claude', codex: 'codex' }

/** The agents whose own servers Renshi cannot list. */
const UNSEEN = new Set<ProviderId>(['deepseek'])

const sameConnectors = (a: Connectors, b: Connectors) => {
  const key = (c: Connectors) => JSON.stringify([c.servers.map((s) => [s.installationId, s.server, s.name]), c.exclude.map((s) => s.name)])
  return key(a) === key(b)
}

/** The briefing says the same of both: it names them, by their labels too. */
const sameBriefing = (a: Connectors, b: Connectors) => JSON.stringify(a.servers) === JSON.stringify(b.servers)

/**
 * A chat's MCP servers: what its running agent was given, what it says of them, what it asked of Renshi's. In memory, for
 * the life of the agent's process (`cleared`): it describes that process.
 */
export class ChatMcpServers {
  private reported: ReportedServer[] | 'unknown' | null = null
  /** The connectors the process started with, those it is to have since the last check, and its files' servers then. */
  private process?: { given: Connectors; connectors: Connectors; digest: string }
  /** The connectors of the chat before and after the checks that changed them. */
  private checked?: { before: Connectors; after: Connectors }
  private listed = new Map<string, number>()
  /** claude.ai was opened from the list: a connector added there only appears in a new process. */
  private visitedClaudeAi = false
  /** The checks running, with and without reconnecting. */
  private checks = new Map<boolean, Promise<void>>()

  constructor(private host: ChatMcpHost) {}

  private scope(): ConfigScope {
    return { provider: this.host.provider(), cwd: this.host.cwd(), project: this.host.project(), env: this.host.env() }
  }

  /** A new agent process is about to start, with these connectors. */
  started(connectors: Connectors) {
    this.process = { given: connectors, connectors, digest: serversDigest(this.scope()) }
    this.checked = undefined
    this.visitedClaudeAi = false
  }

  /** What the agent says of its servers (`RunnerHost.setMcpServers`). */
  report(servers: ReportedServer[] | 'unknown' | null) {
    if (!servers) return this.cleared()
    // The runner started a new process by itself, after the last one ended.
    if (!this.process) this.started(this.host.connectors())
    if (JSON.stringify(servers) === JSON.stringify(this.reported)) return
    this.reported = servers
    this.host.changed()
  }

  /** The agent asked one of Renshi's servers for its tools and got `count` of them. */
  toolsListed(server: string, count: number) {
    if (this.listed.get(server) === count) return
    this.listed.set(server, count)
    this.host.changed()
  }

  /** The process is gone, and what was known of its servers with it. */
  cleared() {
    const known = this.reported !== null || this.listed.size > 0
    this.process = undefined
    this.checked = undefined
    this.reported = null
    this.listed.clear()
    this.visitedClaudeAi = false
    if (known) this.host.changed()
  }

  list(): ChatMcpServersList {
    const { host, reported } = this
    const provider = host.provider()
    const scope = this.scope()
    const running = reported !== null
    const connectors = (running && this.process?.connectors) || host.connectors()
    return {
      started: running,
      canCheck: running && !!host.runner()?.checkMcpServers,
      unseen: UNSEEN.has(provider),
      servers: mcpRows({
        provider,
        profile: host.profile(),
        reported,
        configured: configuredServers(scope, host.agentServers(), host.claudeAi()),
        apps: host.apps(),
        given: running ? this.process?.given : undefined,
        connectors,
        listed: running ? this.listed : new Map(),
        file: (server) => serverFile(scope, server),
        background: host.background(),
        secrets: host.secrets(),
        fileSecrets: fileSecrets(scope)
      })
    }
  }

  /**
   * Reads every status; `reconnect`: after connecting again the servers that are not connected. A sign-in may then have
   * changed which connector this agent is to use (its own again): the rows say so at once, the agent follows at the next
   * message. Without it (the list opens), it only reads: opening the list never starts the agent again.
   */
  check(reconnect: boolean): Promise<void> {
    const running = this.checks.get(reconnect)
    if (running) return running
    const check = this.readAgain(reconnect).finally(() => this.checks.delete(reconnect))
    this.checks.set(reconnect, check)
    return check
  }

  private async readAgain(reconnect: boolean) {
    const { process } = this
    const runner = this.host.runner()
    if (!process || !runner?.checkMcpServers) return
    const start = this.host.connectors()
    const before = this.beforeCheck() ?? start
    await runner.checkMcpServers(reconnect)
    if (!reconnect || this.process !== process) return
    const now = this.host.connectors()
    if (!sameBriefing(start, now)) this.checked = { before, after: now }
    if (sameConnectors(now, process.connectors)) return
    process.connectors = now
    this.host.changed()
  }

  /** The connectors the chat would have without its checks, while nothing else changed them since. */
  beforeCheck(): Connectors | undefined {
    const { checked } = this
    return checked && sameBriefing(checked.after, this.host.connectors()) ? checked.before : undefined
  }

  /**
   * The next message needs a new process for the servers to be what the list says, or the files do. Not while the agent
   * has work in the background (a dev server), which it would end: the first message after that work starts it.
   */
  needsRestart(): boolean {
    const { process } = this
    if (!process || this.host.background()) return false
    if (!sameConnectors(process.given, process.connectors)) return true
    return this.visitedClaudeAi || process.digest !== serversDigest(this.scope())
  }

  /** Opens a row's place outside Renshi. The row is looked up again from its id: the window knows no path and no address. */
  async open(id: string, opener: Opener): Promise<void> {
    const row = this.list().servers.find((s) => s.id === id)
    switch (row?.place?.kind) {
      case 'claude.ai':
        await opener.url(CLAUDE_AI_CONNECTORS)
        this.visitedClaudeAi = true
        return
      case 'sign-in':
        return this.signIn(row, opener)
      case 'agent-file': {
        const server = this.known().find((s) => `own:${s.name}` === id)
        const file = server && serverFile(this.scope(), server)
        if (!file) throw new PlainError('That file is gone.')
        return opener.file(file.path)
      }
      default:
        throw new PlainError('This server is no longer in the list.')
    }
  }

  private known(): ReportedServer[] {
    const configured = configuredServers(this.scope(), this.host.agentServers(), this.host.claudeAi())
    return [...(Array.isArray(this.reported) ? this.reported : []), ...configured]
  }

  private async signIn({ name }: McpServerRow, opener: Opener) {
    const provider = this.host.provider()
    const runner = this.host.runner()
    let failure: string | undefined
    const address = await (runner?.signInMcpServer?.(name) ?? Promise.reject(new Error(`${AGENT_NAMES[provider]} is not running.`))).catch((err: unknown) => {
      failure = errorMessage(err)
    })
    // It comes from the server: nothing but a web page is opened.
    if (address && !isWebUrl(address)) failure = 'The server gave no web page.'
    // A new error, without the first one as its cause: Electron logs what a handler throws.
    if (failure !== undefined) throw new PlainError(this.signInFailure(name, failure))
    // None: it was signed in already.
    if (address) await opener.url(address)
  }

  private signInFailure(name: string, message: string): string {
    const files = fileSecrets(this.scope())
    const secrets = [...this.host.secrets(), ...this.known().filter((s) => s.name === name).flatMap((s) => secretsOf(s, files))]
    const why = (cleanError(message, secrets) ?? 'The server did not say why').replace(/[.\s]*$/, '.')
    const cli = SIGN_IN_COMMAND[this.host.provider()]
    return `${why}${cli ? ` You can also run: ${shellInvocation(cli, ['mcp', 'login', name])}` : ''}`
  }
}

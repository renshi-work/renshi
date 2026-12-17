import type { PermissionMode } from '../../../../shared/core/agents'
import type { CallRow } from '../../../interactive-results/shared'
import { mainKey, type AppKeyRequest } from '../../shared'
import type { ChatConnector } from './agent-connectors'
import { ConnectorPages } from './connector-pages'

/** What one chat gives its apps: the user's card (a permission, the keys check_app asks for), a notice, its briefings. */
export interface ChatAppsHost {
  /** The composer's card asking leave to use a tool; "always" = Allow for this chat. `page`: the server whose page asked. */
  requestPermission(toolName: string, input: unknown, canAlwaysAllow: boolean, signal: AbortSignal, page?: string): Promise<'allow' | 'always' | 'deny'>
  /** The chat's permission mode now (Full access asks nothing). */
  permissionMode(): PermissionMode
  /** The connectors its agent was given, else those it would get now. */
  connectors(): ChatConnector[]
  /** Its agent's calls still running, as their rows have them. */
  running(): CallRow[]
  /** The composer's card asking for the keys of an app being built (`PermissionRequest.appKey`), `title` in the notification; resolves once answered or skipped. */
  askKeys(request: AppKeyRequest, title: string, signal: AbortSignal): Promise<unknown>
  /** A quiet line in the chat. */
  notice(text: string): void
  /** The tools the session's chats get changed: their agents are told with the next message. */
  briefingsChanged(): void
}

/**
 * A chat's dealings with the apps' connectors and the app it builds, kept for as long as the chat is open: the connector
 * tools the user allowed for it, the connectors it said were down, the keys check_app already asked for.
 */
export class ChatApps {
  /** Connector tools the user allowed for this chat ("Allow for this chat"), until Renshi quits. */
  private allowedTools = new Set<string>()
  /** When each connector's "unavailable" notice was last posted: once per agent start is enough. */
  private connectorNotices = new Map<string, number>()
  /** Keys check_app asked for in this chat (`<holder>:<name>`): each once, a Skip is not asked again. */
  private askedKeys = new Set<string>()

  /** The pages its connectors' servers ship (features/interactive-results' `ConnectorSource`), whatever its agent. */
  readonly pages: ConnectorPages

  constructor(private host: ChatAppsHost) {
    this.pages = new ConnectorPages({
      connectors: () => host.connectors(),
      target: () => ({ permissionMode: () => host.permissionMode(), apps: this }),
      running: () => host.running()
    })
  }

  /**
   * Asks before a connector's tool set to Ask runs; "Allow for this chat" covers that tool for the rest of the chat.
   * `page`: the server whose page asked for it (the card says so).
   */
  async approveTool(toolName: string, input: unknown, signal: AbortSignal, page?: string): Promise<boolean> {
    if (this.allowedTools.has(toolName)) return true
    const decision = await this.host.requestPermission(toolName, input, true, signal, page)
    if (decision === 'always') this.allowedTools.add(toolName)
    return decision !== 'deny'
  }

  /** An app's connector could not be reached when the agent looked for its tools: one quiet notice in the chat. */
  connectorDown(installationName: string, why: string) {
    const last = this.connectorNotices.get(installationName) ?? 0
    if (Date.now() - last < 10 * 60_000) return
    this.connectorNotices.set(installationName, Date.now())
    this.host.notice(`The ${installationName} connector is unavailable: ${why}.`)
  }

  /** check_app: asks the user for the keys the app being built misses (the composer's card), each at most once per chat. Those entered are saved. */
  async askAppKeys(request: AppKeyRequest, signal: AbortSignal): Promise<void> {
    const id = (name: string) => `${request.holder}:${name}`
    const defs = request.defs.filter((def) => !this.askedKeys.has(id(def.name)))
    if (!defs.length) return
    for (const def of defs) this.askedKeys.add(id(def.name))
    const needed = mainKey(defs)!
    await this.host.askKeys({ ...request, defs }, `${request.app} needs ${needed.label ?? needed.name}.`, signal)
  }

  /** The tools the session's chats get changed (an app being built connected its connector): their agents are told with the next message. */
  toolsChanged() {
    this.host.briefingsChanged()
  }
}

import type { PermissionMode } from '../../../../shared/core/agents'
import type { ChatId } from '../../../../shared/core/ids'
import type { JobAsk } from '../../../../main/jobs/session-jobs'
import type { CallRow } from '../../../interactive-results/shared'
import { mainKey, type AppKeyRequest, type AppToolRow } from '../../shared'
import type { ChatConnector } from './agent-connectors'
import { ConnectorPages } from './connector-pages'

/** What one chat gives its apps: the user's card (a permission, the keys check_app asks for), a notice, its briefings. */
export interface ChatAppsHost {
  sessionId(): string
  chatId(): ChatId
  /** The composer's card asking leave to use a tool; "always" = Allow for this chat. `page`: the server whose page asked. */
  requestPermission(toolName: string, input: unknown, canAlwaysAllow: boolean, signal: AbortSignal, page?: string): Promise<'allow' | 'always' | 'deny'>
  /** The chat's permission mode now (Full access asks nothing). */
  permissionMode(): PermissionMode
  /** Before a command an app's own tool runs for the session (`Chat.approveJob`). */
  approveJob(toolName: string, ask: JobAsk, signal: AbortSignal): Promise<boolean>
  /** The apps' servers its agent was given, else those it would get now. */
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

/** How long what a tool gave the person waits for its row, and how many wait. */
const ANSWER_KEPT_MS = 15 * 60_000
const MAX_ANSWERS = 20

/** An input as text with its keys in order, so the agent's report of it matches what the tool got. */
function sameInput(value: unknown): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v
  try {
    return JSON.stringify(sorted(value ?? {}))
  } catch {
    return ''
  }
}

/**
 * A chat's dealings with the apps' servers and the app it builds, kept for as long as the chat is open: the tools the
 * user allowed for it, the servers it said were down, the keys check_app already asked for.
 */
export class ChatApps {
  /** The apps' tools the user allowed for this chat ("Allow for this chat"), until Renshi quits. */
  private allowedTools = new Set<string>()
  /** When each server's "unavailable" notice was last posted: once per agent start is enough. */
  private connectorNotices = new Map<string, number>()
  /** Keys check_app asked for in this chat (`<holder>:<name>`): each once, a Skip is not asked again. */
  private askedKeys = new Set<string>()
  /** What the apps' own tools gave the person, until the call's row ends (`takeAnswer`): oldest first. */
  private answers: { name: string; input: string; row: AppToolRow; at: number }[] = []

  /** The pages its connectors' servers ship (features/interactive-results' `ConnectorSource`), whatever its agent. */
  readonly pages: ConnectorPages

  constructor(private host: ChatAppsHost) {
    this.pages = new ConnectorPages({
      connectors: () => host.connectors(),
      target: () => ({
        sessionId: host.sessionId(),
        chatId: host.chatId(),
        permissionMode: () => host.permissionMode(),
        approveJob: (toolName, ask, signal) => host.approveJob(toolName, ask, signal),
        apps: this
      }),
      running: () => host.running()
    })
  }

  /**
   * Asks before an app's tool set to Ask runs; "Allow for this chat" covers that tool for the rest of the chat.
   * `page`: the server whose page asked for it (the card says so).
   */
  async approveTool(toolName: string, input: unknown, signal: AbortSignal, page?: string): Promise<boolean> {
    if (this.allowedTools.has(toolName)) return true
    const decision = await this.host.requestPermission(toolName, input, true, signal, page)
    if (decision === 'always') this.allowedTools.add(toolName)
    return decision !== 'deny'
  }

  /** One of an app's servers could not be reached when the agent looked for its tools: one quiet notice in the chat. */
  connectorDown(title: string, why: string) {
    const last = this.connectorNotices.get(title) ?? 0
    if (Date.now() - last < 10 * 60_000) return
    this.connectorNotices.set(title, Date.now())
    this.host.notice(`The tools of ${title} are unavailable: ${why}.`)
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

  /**
   * An app's own tool answered an agent's call (`toolName` as the chat's row names it, `mcp__<server>__<tool>`) with files
   * or a page for the person: kept until that row ends (the agent reports it after it got the answer).
   */
  answered(toolName: string, input: unknown, row: AppToolRow) {
    const now = Date.now()
    this.answers = [...this.answers.filter((a) => now - a.at < ANSWER_KEPT_MS).slice(-MAX_ANSWERS + 1), { name: toolName, input: sameInput(input), row, at: now }]
  }

  /** What the call of this row gave the person, once: the same tool and input, else the oldest call of that tool. */
  takeAnswer(toolName: string, input: unknown): AppToolRow | undefined {
    const wanted = sameInput(input)
    const index = [this.answers.findIndex((a) => a.name === toolName && a.input === wanted), this.answers.findIndex((a) => a.name === toolName)].find((i) => i >= 0)
    if (index === undefined) return undefined
    const [found] = this.answers.splice(index, 1)
    return found.row
  }

  /** The tools the session's chats get changed (check_app listed the tools of an app being built): their agents are told with the next message. */
  toolsChanged() {
    this.host.briefingsChanged()
  }
}

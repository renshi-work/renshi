import type { PermissionMode } from '../../../../shared/core/agents'
import type { ContextChange } from '../../../../shared/core/context'
import { untrusted } from '../../../../shared/core/untrusted'
import { withUntrustedRule } from '../check-report'
import { holderName } from '../keys/holders'
import type { ChatId } from '../../../../shared/core/ids'
import type { JobAsk } from '../../../../main/jobs/session-jobs'
import type { CallRow } from '../../../interactive-results/shared'
import { isPreviewHolder, mainKey, type AppKeyRequest, type AppToolRow } from '../../shared'
import type { ChatConnector } from './agent-connectors'
import { ConnectorPages } from './connector-pages'

/** What one chat gives its apps: the user's card (a permission, the keys check_app asks for), a notice, its briefings. */
export interface ChatAppsHost {
  sessionId(): string
  chatId(): ChatId
  /**
   * The composer's card asking leave to use a tool; "always" = Allow for this chat. `page`: the server whose page asked.
   * `given`: allowed with no card shown (what a routine's run was allowed).
   */
  requestPermission(toolName: string, input: unknown, canAlwaysAllow: boolean, signal: AbortSignal, page?: string): Promise<'allow' | 'always' | 'deny' | 'given'>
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
  /** SDK 1.6: what the apps' pages in the chat have to tell its agent (`chat.setContext`), newest first. */
  pageContexts?(): PageContextNote[]
  /** SDK 1.6: those went with a message (`contextNote`): not said again. Gives what puts them back (`takeBackContext`). */
  contextTold?(callIds: string[]): () => void
}

/** What one app's page in the chat has to tell the agent: its call, the app's holder, the tool as people name it. */
export interface PageContextNote {
  callId: string
  holder: string
  tool: string
  text: string
  at: number
}

/** The calls whose page's words go with one message: the newest. */
const CONTEXT_CALLS = 5

/** `at` as the agent reads it: "14:07 (2026-12-17)", in the user's time. */
function asOf(at: number): string {
  const d = new Date(at)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(d.getHours())}:${two(d.getMinutes())} (${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())})`
}

/** A card's answer as `ChatApps.approveTool` gives it. */
const approval = (decision: 'allow' | 'always' | 'deny' | 'given'): 'asked' | 'allowed' | false =>
  decision === 'deny' ? false : decision === 'given' ? 'allowed' : 'asked'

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
  /** What puts back the pages' words the last message carried (`contextNote`), until its turn ends. */
  private contextBack?: () => void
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
   * `page`: the server whose page asked for it (the card says so). `always`: an own tool that asks each time.
   * `asked`: the user answered a card for this very call (`ToolContext.asked`); `allowed`: no card was shown (an earlier
   * "Allow for this chat", a routine's allowance); false: declined.
   */
  async approveTool(toolName: string, input: unknown, signal: AbortSignal, page?: string, always = false): Promise<'asked' | 'allowed' | false> {
    // `asks: 'always'` (SDK 1.6): each call, whatever was allowed before, and no "Allow for this chat" to give.
    if (always) return approval(await this.host.requestPermission(toolName, input, false, signal, page))
    if (this.allowedTools.has(toolName)) return 'allowed'
    const decision = await this.host.requestPermission(toolName, input, true, signal, page)
    if (decision === 'always') this.allowedTools.add(toolName)
    return approval(decision)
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

  /**
   * SDK 1.6, a note of `Chat.deliver`: what the apps' pages in this chat told the agent since (`chat.setContext`), the
   * latest text of each call, for the newest few calls; fenced, as the page's words may quote others'. Once told, a text
   * is not said again (a restart included: `contextTold` keeps it with the call); only those sent are told, the older
   * ones wait for the next message. Empty when there is nothing new.
   */
  contextNote(): string {
    this.contextBack = undefined
    const pending = this.host.pageContexts?.() ?? []
    if (!pending.length) return ''
    const shown = pending.slice(0, CONTEXT_CALLS)
    this.contextBack = this.host.contextTold?.(shown.map((p) => p.callId))
    const lines = shown.map((p) => {
      const app = holderName(p.holder)
      return `- ${app}, ${p.tool}, as of ${asOf(p.at)}: ${untrusted(app, p.text)}`
    })
    return withUntrustedRule(["What the apps' pages in this chat say now, each for one of your calls (the user sees and uses these pages):", ...lines]).join('\n')
  }

  /** The message that carried `contextNote` may not have reached the agent (its send failed): its words wait again. */
  takeBackContext() {
    this.contextBack?.()
    this.contextBack = undefined
  }

  /** The turn that carried `contextNote` ended: what it told stays told. */
  contextSettled() {
    this.contextBack = undefined
  }

  /** SDK 1.6: the app a page that sends the user's message is of (`chat.send`), by name; none for a preview (the agent's code). */
  pageApp(holder: string): string | undefined {
    return isPreviewHolder(holder) ? undefined : holderName(holder)
  }

  /** SDK 1.6: the Context tab's lines for what goes with the next message: one per app whose page has something to tell. */
  pendingContext(): ContextChange[] {
    const pending = (this.host.pageContexts?.() ?? []).slice(0, CONTEXT_CALLS)
    return pending.map((p) => ({ label: `${holderName(p.holder)}’s page`, detail: p.tool }))
  }
}

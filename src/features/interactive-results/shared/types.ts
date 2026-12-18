import type { ChatId } from '../../../shared/core/ids'

/** Whose page it is: pages of one server in one chat share an origin, every other page has another. */
export interface ResultOwner {
  sessionId: string
  chatId: ChatId
  /** The MCP server as the chat's agent names it. */
  server: string
}

/**
 * The sites a page declares (`_meta.ui.csp` of its resource), as its server wrote them: nothing here is checked yet
 * (main's `pageCsp` drops what is malformed).
 */
export interface DeclaredSites {
  connectDomains?: unknown
  resourceDomains?: unknown
  frameDomains?: unknown
  baseUriDomains?: unknown
}

/** A page main serves, until it is revoked. */
export interface ResultPage {
  /** `renshi-result://<owner>/<page>`: the only address that shows it. */
  url: string
  /** The sites it may load from, as its header names them (`mobbin.com` for its subdomains too), in the order declared. */
  sites: string[]
}

/** Why a page is not shown: its tool row takes its place. */
export type ResultFailure =
  /** The page, or the tool's result, is over the size limit. */
  | 'too-large'
  /** More pages are open than `LIMITS.pages`. */
  | 'too-many'
  /** It never said it was ready (offline, a page that is no MCP App). */
  | 'timeout'
  /** Its address did not load. */
  | 'load'
  /** Its process ended. */
  | 'crashed'
  /** Something else is in its frame (Chromium's error page). */
  | 'replaced'
  /** It sent messages without end. */
  | 'flood'
  /** It has its result and says it has nothing to show. */
  | 'empty'
  /** None of its pictures loads: their server refuses them (their addresses expired). */
  | 'expired'
  /** None of its pictures loads: their server is not reached. */
  | 'offline'

/** A press or key as main saw it, before any page did. */
export type FrameInput =
  /** The left button, down then up, in CSS pixels of the window. */
  | { kind: 'press' | 'release'; x: number; y: number }
  /** Enter or Space, or Escape, with the keyboard in the page at `url`. */
  | { kind: 'key' | 'escape'; url: string }

/** What an MCP tool returned, whole (MCP's `CallToolResult`). */
export interface ResultContent {
  content: unknown[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
  _meta?: Record<string, unknown>
}

/** How the call of a page's tool ended. */
export type ResultOutcome = { result: ResultContent } | { cancelled: string }

/** A tool of the page's server. */
export interface ResultTool {
  name: string
  /** `_meta.ui.visibility`: who may call it, both when left out. */
  visibility?: readonly string[]
}

/** MCP's `ReadResourceResult`. */
export interface ResultResource {
  contents: { uri: string; mimeType?: string; text?: string; blob?: string; _meta?: Record<string, unknown> }[]
}

/**
 * SDK 1.6: an installed app's own tool whose call shows as one of the app's pages (`ToolDef.page`), drawn by the app's
 * own frame (`AppFrame`), not in a frame of this feature: the app is code the user chose, not a server's page.
 */
export interface AppPageRef {
  /** The installation (or preview) whose tool it is: `AppHolder.id`. */
  holder: string
  /** The app's route that shows it (`/agent/review`). */
  path: `/${string}`
  /** The tool, as the app names it (`draft_replies`), and its title (`Reply review`). */
  tool: string
  title?: string
}

/**
 * Where a tool's page is: its server, as the chat's agent names it, and the page's `ui://` address there; or, for an
 * app's own tool, the app's page (`app`).
 */
export type ToolPageRef = { server: string; uri: string } | { server: string; app: AppPageRef }

/**
 * What one agent gives for pages, one small source each (Claude Code's: agents/main/claude-pages.ts). Each method reads
 * the agent as it is now: one not running, or one too old for a step, throws.
 */
export interface ResultSource {
  /** The page a call of `tool` (as its row names it: `mcp__<server>__<tool>`) shows, or undefined. Never throws. */
  page(tool: string): Promise<ToolPageRef | undefined>
  /** Reads a `ui://` resource of `server` with the user's sign-in. */
  read(server: string, uri: string): Promise<ResultResource>
  /** The server's tools, as a page sees them. */
  tools(server: string): Promise<ResultTool[]>
  /** Calls a tool of `server` for its page, the user asked as for any call of the agent's. A refusal throws. */
  call(server: string, tool: string, args: Record<string, unknown>): Promise<ResultContent>
}

/** A call of the agent's, as its transcript row has it. */
export interface CallRow {
  id: string
  /** `mcp__<server>__<tool>`. */
  name: string
  input: unknown
}

/**
 * The pages of the servers Renshi itself is the client of (the installed apps' connectors: features/apps), whatever the
 * chat's agent: a `ResultSource` for the servers it `owns`, which also saw each call's whole result pass.
 */
export interface ConnectorSource extends ResultSource {
  /** `server`, as the agent names it, is one of the chat's connectors. */
  owns(server: string): boolean
  /** The whole result of the row's call as the server gave it, once that call ended; undefined when none is matched to it. */
  result(row: CallRow): ResultContent | undefined
  /** SDK 1.6: what an app's own tool's `run` gave for its page, once `result` took the row's call; undefined for none. */
  data?(row: CallRow): { value: unknown } | undefined
}

/** SDK 1.6: what an app's page in a chat told the agent (`chat.setContext`). */
export interface PageContext {
  /** The latest text, waiting for the user's next message, and when it was said. */
  pending?: { text: string; at: number }
  /** The text that went with a message: not said again. */
  told?: string
}

/** A call with a page as the chat keeps it beside its transcript: never in the transcript, which goes to the window. */
export interface SavedCall {
  server: string
  /** The server's page (`ui://`); an app's own tool's call has `app` instead (and an empty `uri`). */
  uri: string
  /** SDK 1.6: an app's own tool's call, shown by the app's page in its own frame. */
  app?: AppPageRef
  /** SDK 1.6: what the app's `run` gave, for its page (`useToolCall().data`), once the call ended. */
  data?: unknown
  /** SDK 1.6: what the app's page told the agent. */
  context?: PageContext
  /** The call's arguments, whole: what the page is sent. */
  input: Record<string, unknown>
  /** Its result once it ended, whole. */
  result?: ResultContent
  /** The page's last height. */
  height?: number
  /** None of its pictures loads any more (their addresses expired): the call's saved images show from then on. */
  expired?: true
}

/** A call's page, opened for the window: an address that answers until it is closed; or an app's page (`app`). */
export type OpenedCall =
  | { page: ResultPage; server: string; input: Record<string, unknown>; result?: ResultContent; height?: number; tools: ResultTool[] }
  | OpenedAppCall
  | { failed: ResultFailure | 'missing' }

/**
 * SDK 1.6: an app's own tool's call, for the app's page that shows it: nothing is registered, the window opens it again
 * to see it end. `ended`: the call is over (`data` then is what `run` gave; `failed`: it threw).
 */
export interface OpenedAppCall {
  app: AppPageRef
  server: string
  input: Record<string, unknown>
  data?: unknown
  ended?: true
  failed?: true
  height?: number
}

/** One call of a chat. */
export interface CallRef {
  chatId: ChatId
  callId: string
}

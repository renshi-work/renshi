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

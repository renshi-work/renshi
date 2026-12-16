import { LIMITS, type ResultContent, type ResultResource, type ResultTool } from '../shared'
import type { Presses } from './presses'
import { Rate } from './rate'

/** What a chat does for a page. One left out is refused to the page, and not offered to it. */
export interface ResultActions {
  /** Opens a link the user pressed: `http` or `https`, checked. */
  onOpenLink?(url: string): void
  /** Calls a tool of the page's server, which its server lets pages call. A rejection's message never reaches the page. */
  onCallTool?(call: { name: string; arguments: Record<string, unknown> }): Promise<ResultContent>
  /** Reads a `ui://` resource of the page's server. */
  onReadResource?(uri: string): Promise<ResultResource>
  /** Puts text in the message box, never sent. */
  onDraft?(text: string): void
}

/** A refusal as the page gets it (JSON-RPC's error, MCP Apps' own code). */
export class Refused extends Error {
  readonly code = -32000
}

/** Whether a page may call this tool: its server says so, or says nothing. */
export const callableByPage = ({ visibility }: ResultTool) => !visibility || visibility.includes('app')

/** The address of a link a page may open, or undefined: `http(s)`, with no user name that could pass for the site. */
export function pageLink(url: unknown): string | undefined {
  if (typeof url !== 'string' || url.length > LIMITS.linkSize) return undefined
  const link = URL.canParse(url) ? new URL(url) : undefined
  return link && /^https?:$/.test(link.protocol) && !link.username && !link.password ? link.href : undefined
}

// Control characters but a tab and a line break, and the marks that make text read in another order than it is written.
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g

/** The words of a page's `ui/message`, or undefined when it holds anything else, or nothing, or too much. */
export function draftText(content: unknown): string | undefined {
  const blocks = Array.isArray(content) ? (content as { type?: unknown; text?: unknown }[]) : []
  if (!blocks.length || !blocks.every((block) => block?.type === 'text' && typeof block.text === 'string')) return undefined
  const text = blocks.map((block) => block.text).join('\n').replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim()
  return text && text.length <= LIMITS.draftSize ? text : undefined
}

export interface RequestRules {
  presses: Presses
  /** Read at each request: the chat's answers may change while the page is shown. */
  actions(): ResultActions
  tools(): readonly ResultTool[]
  now?: () => number
}

/** A page's requests, each checked before the chat hears of it. Every refusal throws `Refused`. */
export function pageRequests({ presses, actions, tools, now = () => performance.now() }: RequestRules) {
  const calls = new Rate(LIMITS.callRate, LIMITS.callBurst, now)
  let open = 0
  const limited = async <T>(run: () => Promise<T>, failed: string): Promise<T> => {
    if (open >= LIMITS.callsOpen || !calls.take()) throw new Refused('Too many requests.')
    open++
    try {
      return await run()
    } catch {
      // The reason may name a file or an account of the user's.
      throw new Refused(failed)
    } finally {
      open--
    }
  }

  return {
    async openLink(address: unknown) {
      const url = pageLink(address)
      if (!actions().onOpenLink || !url) throw new Refused('This link cannot be opened.')
      if (!(await presses.take())) throw new Refused('A link opens only when the user presses it.')
      actions().onOpenLink?.(url)
    },

    async draft(role: unknown, content: unknown) {
      const text = role === 'user' ? draftText(content) : undefined
      if (!actions().onDraft || !text) throw new Refused('This message cannot be drafted.')
      if (!(await presses.take())) throw new Refused('A message is drafted only when the user presses for it.')
      actions().onDraft?.(text)
    },

    async callTool(name: string, args: Record<string, unknown> | undefined): Promise<ResultContent> {
      const { onCallTool } = actions()
      const tool = tools().find((t) => t.name === name)
      if (!onCallTool || !tool || !callableByPage(tool)) throw new Refused('This tool is not available to the page.')
      return limited(() => onCallTool({ name, arguments: args ?? {} }), 'The tool call failed.')
    },

    async readResource(uri: string): Promise<ResultResource> {
      const { onReadResource } = actions()
      if (!onReadResource || !/^ui:\/\/\S+$/.test(uri) || uri.length > LIMITS.linkSize) throw new Refused('This resource is not available to the page.')
      return limited(() => onReadResource(uri), 'The resource could not be read.')
    }
  }
}

export type PageRequests = ReturnType<typeof pageRequests>

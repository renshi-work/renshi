import { defineContract } from '../../../shared/ipc-contract'
import type { CallRef, FrameInput, OpenedCall, ResultContent, ResultFailure, ResultResource, ResultTool } from './types'

export type * from './types'
export { LIMITS } from './limits'

/** Whether a page may call this tool: its server says so, or says nothing. */
export const callableByPage = ({ visibility }: Pick<ResultTool, 'visibility'>) => !visibility || visibility.includes('app')

/** Whether the agent is offered this tool: the standard keeps one its server reserves for its page (`['app']`) from it. */
export const offeredToModel = ({ visibility }: Pick<ResultTool, 'visibility'>) => !visibility || visibility.includes('model')

/** A tool's `_meta.ui` as its server lists it: its page (`resourceUri`; the flat `ui/resourceUri` deprecated) and `visibility`. */
export function toolUi(tool: { _meta?: Record<string, unknown> }): { uri?: string; visibility?: string[] } {
  const meta = tool._meta ?? {}
  const ui = meta.ui && typeof meta.ui === 'object' ? (meta.ui as { resourceUri?: unknown; visibility?: unknown }) : {}
  const uri = typeof ui.resourceUri === 'string' ? ui.resourceUri : typeof meta['ui/resourceUri'] === 'string' ? meta['ui/resourceUri'] : undefined
  const visibility = Array.isArray(ui.visibility) ? ui.visibility.filter((v): v is string => typeof v === 'string') : undefined
  return { ...(uri && /^ui:\/\/\S+$/.test(uri) && { uri }), ...(visibility && { visibility }) }
}

/** What the window asks of a chat's pages. Main finds the call's server itself: the window never names one. */
export interface InteractiveResultsCalls {
  /** Registers the call's saved page (waits for one still being read): its address answers until `close`. */
  open(call: CallRef): Promise<OpenedCall>
  /** The call's result, once it ended. */
  result(call: CallRef): Promise<ResultContent | null>
  close(url: string): void
  /** The page's height, kept for next time. */
  height(call: CallRef & { height: number }): void
  /** A tool of the call's server, for its page: the user is asked as for the agent's own calls. */
  callTool(call: CallRef & { name: string; arguments: Record<string, unknown> }): Promise<ResultContent>
  /** A `ui://` resource of the call's server. */
  readResource(call: CallRef & { uri: string }): Promise<ResultResource>
  /** The page could not be shown (telemetry: the reason only). */
  failed(call: CallRef & { reason: ResultFailure }): void
  /**
   * SDK 1.6, an app's page in the chat (`chat.send`), after the user's press there: the user's message in that chat,
   * tagged as from the app (`TranscriptItem.from`). Only for an installed app's own tool's call.
   */
  send(call: CallRef & { text: string }): Promise<void>
  /** SDK 1.6 (`chat.setContext`): what the app's page tells the agent with the next message, the latest replacing the one before. */
  context(call: CallRef & { text: string }): Promise<void>
}

/** What main tells the window of the pages it shows. Sent only while one is loaded. */
export interface InteractiveResultsEvents {
  input: { input: FrameInput }
  failed: { url: string; reason: ResultFailure }
}

export const interactiveResultsContract = defineContract<InteractiveResultsCalls, InteractiveResultsEvents>('interactiveResults', {
  calls: { open: 'invoke', result: 'invoke', close: 'send', height: 'send', callTool: 'invoke', readResource: 'invoke', failed: 'send', send: 'invoke', context: 'invoke' },
  events: { input: true, failed: true }
})

import { defineContract } from '../../../shared/ipc-contract'
import type { CallRef, FrameInput, OpenedCall, ResultContent, ResultFailure, ResultResource, ResultTool } from './types'

export type * from './types'
export { LIMITS } from './limits'

/** Whether a page may call this tool: its server says so, or says nothing. */
export const callableByPage = ({ visibility }: ResultTool) => !visibility || visibility.includes('app')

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
}

/** What main tells the window of the pages it shows. Sent only while one is loaded. */
export interface InteractiveResultsEvents {
  input: { input: FrameInput }
  failed: { url: string; reason: ResultFailure }
}

export const interactiveResultsContract = defineContract<InteractiveResultsCalls, InteractiveResultsEvents>('interactiveResults', {
  calls: { open: 'invoke', result: 'invoke', close: 'send', height: 'send', callTool: 'invoke', readResource: 'invoke', failed: 'send' },
  events: { input: true, failed: true }
})

import { defineContract } from '../../../shared/ipc-contract'
import type { FeedbackDiagnostics, FeedbackReport, SendResult, WindowCapture } from './types'
import type { ChatId } from '../../../shared/core/ids'

export type * from './types'
export { activityLine, agentTags, alwaysSentText, chatTraceNote, errorsText, logLinesText, turnsLabel } from './format'

/** What Send feedback asks of main: `window.api.feedback`. */
export interface FeedbackCalls {
  /** The app window as shown, the browser's native views included, for the renderer to composite. */
  captureWindow(): Promise<WindowCapture>
  /** The system, installed agents, recent errors and log lines (paths redacted); what `send` sends. */
  diagnostics(): Promise<FeedbackDiagnostics>
  /** A chat's last `last` turns (or all) as Markdown, paths redacted (the "Conversation" row's eye and attachment), and how many it has. */
  chatTurns(chatId: ChatId, last: number | 'all'): Promise<{ text: string; total: number }>
  /** Sends the report to the Renshi team (Sentry User Feedback); refused when this build has no Sentry. */
  send(report: FeedbackReport): Promise<SendResult>
  /** Whether the last run did not quit cleanly: true once, at the first ask after launch. */
}

export const feedbackContract = defineContract<FeedbackCalls>('feedback', {
  calls: { captureWindow: 'invoke', diagnostics: 'invoke', chatTurns: 'invoke', send: 'invoke' }
})

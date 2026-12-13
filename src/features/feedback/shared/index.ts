import { defineContract } from '../../../shared/ipc-contract'
import type { ChatShare, ChatTurnsText, FeedbackDiagnostics, FeedbackReport, KeptDraft, RecordingAccess, SendResult, WindowCapture } from './types'
import type { ChatId } from '../../../shared/core/ids'

export type * from './types'
export { looksLikeEmail } from './email'
export { agentTags, alwaysSentText, chatTraceNote, errorsText, hasLogs, logLinesText, turnsLabel } from './format'

/** What Send feedback asks of main: `window.api.feedback`. */
export interface FeedbackCalls {
  /** The app window as shown, the browser's native views included, for the renderer to composite. */
  captureWindow(): Promise<WindowCapture>
  /** The system, installed agents, recent errors and log lines (paths redacted); what `send` sends. */
  diagnostics(): Promise<FeedbackDiagnostics>
  /**
   * A chat's last `last` turns (or all) as sent, paths redacted (Preview; `chatTurns(id, 1)` for the count alone): the Markdown
   * of `chat.md`, the tool calls' input and output its trace adds, and how many turns the chat has.
   */
  chatTurns(chatId: ChatId, last: ChatShare): Promise<ChatTurnsText>
  /**
   * Readies a recording of the window: the OS's leave first (macOS asks once), then lets the window's next
   * `getDisplayMedia` record the window itself, when `granted`.
   */
  prepareRecording(): Promise<RecordingAccess>
  /** Where the OS's leave stands, without asking: for the row to notice it given in System Settings. */
  recordingAccess(): Promise<RecordingAccess>
  /** Opens the OS's Screen Recording settings (macOS). */
  openRecordingSettings(): Promise<void>
  /** Quits and reopens Renshi (a Screen Recording leave given since launch works only then). */
  relaunch(): Promise<void>
  /** Keeps the draft until Renshi reopens (replacing one kept before): System Settings may quit it, or Restart. */
  keepDraft(draft: KeptDraft): Promise<void>
  /** The draft kept before Renshi reopened, at most once (and dropped when kept too long ago); null without one. */
  takeKeptDraft(): Promise<KeptDraft | null>
  /** Sends the report to the Renshi team (Sentry User Feedback); refused when this build has no Sentry. */
  send(report: FeedbackReport): Promise<SendResult>
}

export const feedbackContract = defineContract<FeedbackCalls>('feedback', {
  calls: { captureWindow: 'invoke', diagnostics: 'invoke', chatTurns: 'invoke', prepareRecording: 'invoke', recordingAccess: 'invoke', openRecordingSettings: 'invoke', relaunch: 'invoke', keepDraft: 'invoke', takeKeptDraft: 'invoke', send: 'invoke' }
})

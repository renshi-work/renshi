/** The Feedback feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { feedbackHandlers, type FeedbackHandlersDeps, type FeedbackSend, type FeedbackAttachment } from './handlers'
export type { FeedbackSpan, FeedbackTrace } from './chat-trace'
export type { CaptureHost } from './capture'
export type { DiagnosticsHost } from './diagnostics'
export { recordingGate, type RecordingHost, type ScreenAccess } from './recording'

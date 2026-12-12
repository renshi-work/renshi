import { randomUUID } from 'node:crypto'
import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { TranscriptItem } from '../../../shared/core/transcript'
import { agentTags, errorsText, logLinesText, turnsLabel, type FeedbackCalls, type FeedbackDiagnostics, type FeedbackReport, type SendResult } from '../shared'
import { captureWindow, type CaptureHost } from './capture'
import { countTurns, lastTurns } from './chat-text'
import { chatTrace, type ChatTraceOptions, type FeedbackTrace } from './chat-trace'
import { readDiagnostics, type DiagnosticsHost } from './diagnostics'
import { keptDrafts } from './kept-draft'
import { MAX_RECORDING_BYTES, prepareRecording, recordingAccess, type RecordingHost } from './recording'

/** One file sent with the feedback. */
export interface FeedbackAttachment {
  filename: string
  data: string | Uint8Array
  contentType: string
}

/** What Sentry receives (core's `sendFeedback`, main/telemetry). */
export interface FeedbackSend {
  message: string
  email?: string
  source: string
  /** The installed agents (`agentTags`): always sent, like the system Sentry adds by itself. */
  tags: Record<string, string>
  attachments: FeedbackAttachment[]
  /** "Conversation" as spans in the feedback's own trace (beside `chat.md`), when that row is on. */
  trace?: FeedbackTrace
}

/** At most this many screenshots go with one report. */
export const MAX_SCREENSHOTS = 5

/** What the IPC handlers need from the app. */
export interface FeedbackHandlersDeps {
  capture: CaptureHost
  diagnostics: DiagnosticsHost
  /** The OS's leave to record the screen, and the window's grant to record itself. */
  recording: RecordingHost
  /** Where a draft waits for Renshi to reopen (`keptDrafts`), in the data folder. */
  keptDraftFile: string
  /** An open chat's transcript (throws when the chat is closed or gone). */
  chatItems(chatId: ChatId): TranscriptItem[]
  /** The agent an open chat runs on, by name, and its model when set. */
  chatAgent(chatId: ChatId): { agent: string; model?: string }
  /** What a message's attachment is called (core's `attachableTitle`), for the trace. */
  attachmentTitle: ChatTraceOptions['attachmentTitle']
  /** Items as Markdown (core's `conversationLines`). */
  chatMarkdown(items: TranscriptItem[]): string
  /** Paths taken out (core's `redactPaths` on the app log's folders). */
  redact(text: string): string
  /** Sends to Sentry; refuses when this build has none. */
  send(feedback: FeedbackSend): Promise<SendResult>
  track(event: 'feedback_sent', properties: Record<string, string | number | boolean>): void
}

/** "Conversation" as sent: a heading with how much, then the turns; and how many turns the chat has. */
export function chatTurnsText(deps: Pick<FeedbackHandlersDeps, 'chatItems' | 'chatMarkdown' | 'redact'>, chatId: ChatId, last: number | 'all'): { text: string; total: number } {
  const items = deps.chatItems(chatId)
  const total = countTurns(items)
  return { text: chatMarkdownOf(deps, lastTurns(items, last), last, total), total }
}

function chatMarkdownOf(deps: Pick<FeedbackHandlersDeps, 'chatMarkdown' | 'redact'>, sent: TranscriptItem[], last: number | 'all', total: number): string {
  return deps.redact(`# Conversation: ${turnsLabel(last, total).toLowerCase()}\n${deps.chatMarkdown(sent)}\n`)
}

/** "Conversation" as sent: `chat.md` and the same turns as a trace, read once. */
function conversation(deps: FeedbackHandlersDeps, chat: NonNullable<FeedbackReport['chat']>, now: number): { markdown: string; trace: FeedbackTrace } {
  const items = deps.chatItems(chat.chatId)
  const sent = lastTurns(items, chat.turns)
  const trace = chatTrace(sent, { conversationId: `fb_${randomUUID()}`, ...deps.chatAgent(chat.chatId), redact: deps.redact, attachmentTitle: deps.attachmentTitle, now })
  return { markdown: chatMarkdownOf(deps, sent, chat.turns, countTurns(items)), trace }
}

/**
 * The files a report sends: only the rows that are on, under fixed names, and the error it was opened from. The system
 * is no file: Sentry's own contexts carry it.
 */
export function feedbackAttachments(report: FeedbackReport, diagnostics: FeedbackDiagnostics, chat: string | null): FeedbackAttachment[] {
  const files: FeedbackAttachment[] = report.screenshots
    .slice(0, MAX_SCREENSHOTS)
    .map((png, i) => ({ filename: `screenshot-${i + 1}.png`, data: png, contentType: 'image/png' }))
  // Logs: each file only when it holds something, as the dialog shows it.
  if (report.activity && diagnostics.errors.length) files.push({ filename: 'errors.txt', data: errorsText(diagnostics.errors), contentType: 'text/plain' })
  if (report.activity && diagnostics.log.length) files.push({ filename: 'log.txt', data: logLinesText(diagnostics.log), contentType: 'text/plain' })
  if (report.recording) {
    const { data, type } = report.recording
    files.push({ filename: `recording.${type === 'video/webm' ? 'webm' : 'mp4'}`, data, contentType: type })
  }
  if (chat) files.push({ filename: 'chat.md', data: chat, contentType: 'text/markdown' })
  if (report.error) files.push({ filename: 'error.txt', data: report.error, contentType: 'text/plain' })
  return files
}

/** Main's side of `window.api.feedback`. */
export function feedbackHandlers(deps: FeedbackHandlersDeps): Handlers<FeedbackCalls> {
  // What the dialog showed is what goes: the diagnostics last read for it, not ones read again at Send.
  let shown: FeedbackDiagnostics | null = null
  const kept = keptDrafts(deps.keptDraftFile)
  return {
    captureWindow: () => captureWindow(deps.capture),
    async diagnostics() {
      shown = await readDiagnostics(deps.diagnostics)
      return shown
    },
    chatTurns: (chatId, last) => chatTurnsText(deps, chatId, last),
    prepareRecording: () => prepareRecording(deps.recording),
    recordingAccess: () => recordingAccess(deps.recording),
    relaunch: () => deps.recording.relaunch(),
    keepDraft: (draft) => kept.keep(draft),
    takeKeptDraft: () => kept.take(),
    openRecordingSettings: () => deps.recording.openSettings(),
    async send(report) {
      // Sentry needs words: a report about an error may come without any, the error goes with it.
      const message = report.message?.trim() || (report.error ? '(No message: see error.txt.)' : '')
      if (!message) throw new Error('Write what happened first.')
      if (report.recording && report.recording.data.byteLength > MAX_RECORDING_BYTES) throw new Error('The recording is too large to send. Record a shorter one.')
      const diagnostics = shown ?? (await readDiagnostics(deps.diagnostics))
      const chat = report.chat ? conversation(deps, report.chat, Date.now()) : null
      const email = report.email?.trim() || undefined
      const result = await deps.send({
        message,
        email,
        source: report.entry,
        // `conversation`: the id to look the trace up by in Sentry's Explore → Agents → Conversations.
        tags: { ...agentTags(diagnostics), ...(chat ? { conversation: chat.trace.conversationId } : {}) },
        attachments: feedbackAttachments(report, diagnostics, chat?.markdown ?? null),
        ...(chat ? { trace: chat.trace } : {})
      })
      deps.track('feedback_sent', {
        entry: report.entry,
        screenshots: Math.min(report.screenshots.length, MAX_SCREENSHOTS),
        recording: !!report.recording,
        chat_turns: !report.chat ? 0 : report.chat.turns === 'all' ? -1 : report.chat.turns,
        activity: report.activity,
        error: !!report.error,
        email: !!email,
        queued: result.queued
      })
      return result
    }
  }
}

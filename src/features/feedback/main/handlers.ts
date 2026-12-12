import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { TranscriptItem } from '../../../shared/core/transcript'
import { errorsText, logLinesText, systemJson, turnsLabel, type FeedbackCalls, type FeedbackDiagnostics, type FeedbackReport, type SendResult } from '../shared'
import { captureWindow, type CaptureHost } from './capture'
import { countTurns, lastTurns } from './chat-text'
import { readDiagnostics, type DiagnosticsHost } from './diagnostics'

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
  attachments: FeedbackAttachment[]
}

/** At most this many screenshots go with one report. */
export const MAX_SCREENSHOTS = 5

/** What the IPC handlers need from the app. */
export interface FeedbackHandlersDeps {
  capture: CaptureHost
  diagnostics: DiagnosticsHost
  /** An open chat's transcript (throws when the chat is closed or gone). */
  chatItems(chatId: ChatId): TranscriptItem[]
  /** Items as Markdown (core's `conversationLines`). */
  chatMarkdown(items: TranscriptItem[]): string
  /** Paths taken out (core's `redactPaths` on the app log's folders). */
  redact(text: string): string
  /** Sends to Sentry; refuses when this build has none. */
  send(feedback: FeedbackSend): Promise<SendResult>
  track(event: 'feedback_sent', properties: Record<string, string | number | boolean>): void
}

/** "This chat" as sent: a heading with how much, then the turns; and how many turns the chat has. */
export function chatTurnsText(deps: Pick<FeedbackHandlersDeps, 'chatItems' | 'chatMarkdown' | 'redact'>, chatId: ChatId, last: number | 'all'): { text: string; total: number } {
  const items = deps.chatItems(chatId)
  const total = countTurns(items)
  const body = deps.chatMarkdown(lastTurns(items, last))
  return { text: deps.redact(`# This chat: ${turnsLabel(last, total).toLowerCase()}\n${body}\n`), total }
}

/** The files a report sends: only the rows that are on, under fixed names. */
export function feedbackAttachments(report: FeedbackReport, diagnostics: FeedbackDiagnostics, chat: string | null): FeedbackAttachment[] {
  const files: FeedbackAttachment[] = report.screenshots
    .slice(0, MAX_SCREENSHOTS)
    .map((png, i) => ({ filename: `screenshot-${i + 1}.png`, data: png, contentType: 'image/png' }))
  const system = systemJson(diagnostics, report.include)
  if (system) files.push({ filename: 'system.json', data: system, contentType: 'application/json' })
  if (report.include.errors) files.push({ filename: 'errors.txt', data: errorsText(diagnostics.errors), contentType: 'text/plain' })
  if (report.include.log) files.push({ filename: 'log.txt', data: logLinesText(diagnostics.log), contentType: 'text/plain' })
  if (chat) files.push({ filename: 'chat.md', data: chat, contentType: 'text/markdown' })
  if (report.error) files.push({ filename: 'error.txt', data: report.error, contentType: 'text/plain' })
  return files
}

/** Main's side of `window.api.feedback`. */
export function feedbackHandlers(deps: FeedbackHandlersDeps): Handlers<FeedbackCalls> {
  // What the dialog showed is what goes: the diagnostics last read for it, not ones read again at Send.
  let shown: FeedbackDiagnostics | null = null
  return {
    captureWindow: () => captureWindow(deps.capture),
    async diagnostics() {
      shown = await readDiagnostics(deps.diagnostics)
      return shown
    },
    chatTurns: (chatId, last) => chatTurnsText(deps, chatId, last),
    async send(report) {
      // Sentry needs words: a report about an error may come without any, the error goes with it.
      const message = report.message?.trim() || (report.error ? '(No message: see error.txt.)' : '')
      if (!message) throw new Error('Write what happened first.')
      const diagnostics = shown ?? (await readDiagnostics(deps.diagnostics))
      const chat = report.chat ? chatTurnsText(deps, report.chat.chatId, report.chat.turns).text : null
      const email = report.email?.trim() || undefined
      const result = await deps.send({ message, email, source: report.entry, attachments: feedbackAttachments(report, diagnostics, chat) })
      deps.track('feedback_sent', {
        entry: report.entry,
        screenshots: Math.min(report.screenshots.length, MAX_SCREENSHOTS),
        chat_turns: !report.chat ? 0 : report.chat.turns === 'all' ? -1 : report.chat.turns,
        system: report.include.system,
        agents: report.include.agents,
        errors: report.include.errors,
        log: report.include.log,
        error: !!report.error,
        email: !!email,
        queued: result.queued
      })
      return result
    }
  }
}

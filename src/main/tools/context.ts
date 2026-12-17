import type { RoutineCenter } from '../../features/routines/main'
import type { AgentProfile } from '../../shared/core/profiles'
import type { AgentQuestion } from '../../shared/core/agents'
import type { Chat } from '../chats/chat'
import type { Session } from '../sessions/session'

/**
 * Everything a tool call of one chat's agent may reach, built once per request (`chatToolContext`). Each entry of the
 * gating table in mcp.ts narrows it to what its tools need (downloads: `{ downloads, chatId, signal }`), so a
 * feature's tools never see the rest.
 */
export interface ChatToolContext {
  /** The chat's session: its meta (`session.meta`) and its features (`session.downloads`, …). */
  readonly session: Session
  /** The chat whose agent calls: the gating table narrows it to what each group of tools needs. */
  readonly chat: Chat
  /** The chat's profile when the request came in ("No profile" gets none of the app's tools). */
  readonly profile: AgentProfile
  /** The app's routines, which the routine tools list and change. */
  readonly routines: RoutineCenter
  /** Aborted when the request is (the agent's call was cancelled or its connection dropped). */
  readonly signal: AbortSignal
  /** Asks the user before the agent changes something; false when they deny. */
  approve(toolName: string, details: unknown): Promise<boolean>
  /** Asks the agent's questions in the composer's card: one list of answers per question, null when skipped. */
  askQuestions(questions: AgentQuestion[]): Promise<string[][] | null>
  /** Before a tool runs the project's code (tests, setup): asked once after an agent changed files in the folder (`Chat.approveProjectCode`); false when they deny. */
  approveProjectCode(toolName: string, details: unknown): Promise<boolean>
}

/** The context of one request of `chat`'s agent (a chat of `session`), its waits bound to `signal`. */
export function chatToolContext(session: Session, chat: Chat, signal: AbortSignal): ChatToolContext {
  return {
    session,
    chat,
    profile: chat.profile,
    routines: session.routines,
    signal,
    approve: (toolName, details) => chat.approve(toolName, details, signal),
    askQuestions: (questions) => chat.askQuestions(questions, signal),
    approveProjectCode: (toolName, details) => chat.approveProjectCode(toolName, details, signal)
  }
}

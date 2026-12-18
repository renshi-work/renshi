/**
 * A chat's conversation: messages, the transcript items, the queue, and what the agent asks the user.
 */
import type { AppKeyRequest } from '../../features/apps/shared'
import type { Attachable } from '../attachables'
import type { AgentItem, AgentQuestion } from './agents'
import type { ChatId } from './ids'
import type { MessageOrigin } from './telemetry'

/**
 * A message as the composer writes it: text, and attachments where they were put
 * ("this [login.png] should look like [mock.png]").
 */
export type MessagePart = { text: string } | { artifactId: string }

/**
 * A message the user sent while the agent worked: Renshi keeps it and sends it when the turn ends
 * (`Chat.queue`). Its attachments travel with it (only `artifactId` parts, every one in place).
 */
export interface QueuedMessage {
  id: string
  parts: Array<{ text: string } | { artifactId: string }>
  createdAt: number
  /** Who sent it and with what, for `message_sent` when it goes out. Unset: a retry (`message_retried`), or older versions. */
  origin?: MessageOrigin
}

export type TranscriptItem =
  | {
      id: string
      kind: 'user'
      /** The words only (attachment pills left out): titles and names come from it. */
      text: string
      ts: number
      artifacts?: Attachable[]
      /** The message as written, with its attachments where they were put (only when it had some inline). */
      parts?: MessagePart[]
    }
  | AgentItem
  /**
   * Closes a turn (never shown as a row): when it ended, and whether the user stopped it. `agentRef`: the agent's own
   * id of the conversation's last message then (Claude Code's message uuid), so a branch can copy it up to there.
   */
  | { id: string; kind: 'turn-end'; ts: number; stopped?: true; agentRef?: string }

export interface PermissionRequest {
  id: string
  sessionId: string
  chatId: ChatId
  toolName: string
  input: unknown
  canAlwaysAllow: boolean
  /** Set when the agent asks the user questions instead of asking leave to use a tool: answered with `answerQuestions`. */
  questions?: AgentQuestion[]
  /** Set when check_app waits for keys of the app being built: answered with `answerAppKeys`. */
  appKey?: AppKeyRequest
  /** Set when an agent's call runs a command for the session (`Chat.approveJob`), by main only: what the card says instead of `input`. */
  job?: { title: string; /** Another environment than the session's, by name. */ environment?: string }
  /** A page an MCP server shipped asked for this call, not the agent: that server's name. */
  page?: string
}

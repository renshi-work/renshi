import type { VariableAt } from '../variables'
import type { AgentCommand, BackgroundTask } from '../core/agents'
import type { SessionContext } from '../core/context'
import type { ChatId } from '../core/ids'
import type { ChatData, ChatMeta, ChatOptionsPatch, NewChatOptions } from '../core/sessions'
import type { MessagePart, PermissionRequest, QueuedMessage, TranscriptItem } from '../core/transcript'
import { defineContract } from '../ipc-contract'

/**
 * Where a sent message comes from, carried by the `message_sent` event: the message box (and its queue), a new session's
 * or chat's first message (sent by main), an app starting a session on its items, a branch status button's prompt, or an
 * app shared from the publish or include dialog.
 */
export const MESSAGE_SOURCES = ['composer', 'first_message', 'app_start', 'branch_action', 'app_share'] as const
export type MessageSource = (typeof MESSAGE_SOURCES)[number]

/** `message_sent`'s properties: the source when it is one of the list (it may come from the renderer), else none. */
export const messageSentProperties = (source: unknown): { source: MessageSource } | undefined =>
  MESSAGE_SOURCES.includes(source as MessageSource) ? { source: source as MessageSource } : undefined

/** A session's chats: their messages, settings, tabs and queue: `window.api.chats`. Chat ids are unique across sessions. */
export interface ChatsCalls {
  /** A string is one text part (the browser's Reply); attached items not in the parts go after them. */
  send(chatId: ChatId, message: string | MessagePart[], source: MessageSource): Promise<void>
  interrupt(chatId: ChatId): Promise<void>
  /** Changes a chat's agent, model or permissions; the next message restarts its agent with them. */
  configure(chatId: ChatId, options: ChatOptionsPatch): Promise<void>
  /** Slash commands and skills the chat's agent can run, for the composer's "/" menu. */
  commands(chatId: ChatId): Promise<AgentCommand[]>
  /** What the chat's agent gets from the app (instructions, variables, skills) and the files in `.context`. */
  context(chatId: ChatId): Promise<SessionContext>
  /** Names the chat; the name stops following its first message. */
  rename(chatId: ChatId, name: string): Promise<void>
  /** The chat tabs' +: the session's empty open chat if it has one (`created: false`), else a new one; shown either way. */
  create(sessionId: string, options: NewChatOptions): Promise<{ meta: ChatMeta; created: boolean }>
  /**
   * Closes a chat: its agent goes with the browsers it opened (the ones handed to it return to the user); the
   * conversation stays. One nothing was said in and with no `draft` is deleted instead (`deleted: true`). Refused
   * while its agent runs or for the last open chat.
   */
  close(chatId: ChatId, draft: boolean): Promise<{ deleted: boolean }>
  /** Opens a closed chat again, with its conversation (and its legacy browser's logins). */
  reopen(chatId: ChatId): Promise<void>
  /** Removes a chat for good: conversation and browser data. Findings and artifacts stay with the session. */
  delete(chatId: ChatId): Promise<void>
  /** Shows this chat of its session (and marks it read). */
  activate(chatId: ChatId): Promise<void>
  /** An open chat's live state (for chats opened after the session was loaded); null when closed. */
  get(chatId: ChatId): Promise<ChatData | null>
  /** Queue: Resume, Send now (stops a running turn first), Remove, Edit. */
  resumeQueue(chatId: ChatId): Promise<void>
  sendQueuedNow(chatId: ChatId, messageId: string): Promise<void>
  removeQueued(chatId: ChatId, messageId: string): Promise<void>
  editQueued(chatId: ChatId, messageId: string, parts: MessagePart[]): Promise<void>
  /** Stops one thing the agent left running in the background. */
  stopBackgroundTask(chatId: ChatId, taskId: string): Promise<void>
  /** Stops one subagent at work, by the call that started it (agents in `SUBAGENT_STOP`). */
  stopSubagent(chatId: ChatId, toolUseId: string): Promise<void>
  /**
   * A new chat tab of the same session holding this chat's conversation up to an item: `after` it ("New chat from
   * here" on an answer: the turn's last item), or `before` it (Edit on a message: the message itself is left out). Same
   * agent, model, permissions and profile; refused at `MAX_OPEN_CHATS`. Shown, and returned.
   */
  branch(chatId: ChatId, itemId: string, where: 'after' | 'before'): Promise<ChatMeta>
  /** Sends a user message of the transcript again as a new turn (queued while the agent works). */
  retry(chatId: ChatId, itemId: string): Promise<void>
  /**
   * The user entered the variables the agent asked for (already saved): a new turn without a message, which names them.
   * `entered`: names and where each was saved, never a value. Does nothing while the agent works.
   */
  continueWithVariables(chatId: ChatId, entered: VariableAt[]): Promise<void>
}

export interface ChatsEvents {
  /** A transcript item added, or one already sent changed (same id). */
  item: { sessionId: string; chatId: ChatId; item: TranscriptItem }
  /** The chat's whole state, in place of the one shown: a first message came back, its session could not be made. */
  state: { sessionId: string; chatId: ChatId; state: ChatData }
  /** The chat's agent waits on the user: a permission, its questions or an app's keys. */
  permission: { sessionId: string; chatId: ChatId; request: PermissionRequest }
  permissionResolved: { sessionId: string; chatId: ChatId; requestId: string }
  queue: { sessionId: string; chatId: ChatId; queue: QueuedMessage[]; paused: boolean }
  /** What the chat's agent runs in the background now. */
  background: { sessionId: string; chatId: ChatId; tasks: BackgroundTask[] }
  /** What the chat's agent knows, or what goes with its next message, may have changed: the Context tab reads it again. */
  context: { sessionId: string; chatId: ChatId }
}

export const chatsContract = defineContract<ChatsCalls, ChatsEvents>('chats', {
  calls: {
    send: 'invoke',
    interrupt: 'invoke',
    configure: 'invoke',
    commands: 'invoke',
    context: 'invoke',
    rename: 'invoke',
    create: 'invoke',
    close: 'invoke',
    reopen: 'invoke',
    delete: 'invoke',
    activate: 'invoke',
    get: 'invoke',
    resumeQueue: 'invoke',
    sendQueuedNow: 'invoke',
    removeQueued: 'invoke',
    editQueued: 'invoke',
    stopBackgroundTask: 'invoke',
    stopSubagent: 'invoke',
    branch: 'invoke',
    retry: 'invoke',
    continueWithVariables: 'invoke'
  },
  events: { item: true, state: true, permission: true, permissionResolved: true, queue: true, background: true, context: true }
})

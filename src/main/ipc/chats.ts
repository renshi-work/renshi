import type { VariableAt } from '../../shared/variables'
import type { ChatsCalls } from '../../shared/contracts/chats'
import { chatTelemetry, userSent } from '../../shared/core/telemetry'
import type { AgentCommand } from '../../shared/core/agents'
import type { SessionContext } from '../../shared/core/context'
import type { ChatId } from '../../shared/core/ids'
import type { ChatData, ChatMeta, ChatOptionsPatch, NewChatOptions } from '../../shared/core/sessions'
import type { MessagePart } from '../../shared/core/transcript'
import type { MessageOrigin } from '../../shared/core/telemetry'
import type { Handlers } from '../../shared/ipc-contract'

/** The session a chat belongs to, as the `chats` handlers use it (`Session`). `C` is the chat type (`Chat`). */
export interface ChatOwner<C> {
  /** True while the session's environment or branch changes (a blank session made again). */
  readonly placeChanging: boolean
  closeChat(chat: C, draft: boolean): Promise<{ deleted: boolean }>
  activateChat(chat: C): void
  /** A new chat tab with `chat`'s conversation up to an item (`Session.branchChat`). */
  branchChat(chat: C, itemId: string, where: 'after' | 'before'): Promise<C>
}

/** One open chat, as the `chats` handlers use it (`Chat`). */
export interface ChatHandle {
  readonly meta: ChatMeta
  state(): ChatData
  /** True when it switched the chat to another profile. */
  configure(options: ChatOptionsPatch): boolean
  commands(): Promise<AgentCommand[]>
  context(): SessionContext | Promise<SessionContext>
  rename(name: string): void
  send(parts: MessagePart[], origin: MessageOrigin): Promise<void>
  interrupt(): Promise<void> | void
  resumeQueue(): void
  sendQueuedNow(messageId: string): Promise<void>
  removeQueued(messageId: string): void
  editQueued(messageId: string, parts: MessagePart[]): void
  stopBackgroundTask(taskId: string): Promise<void>
  stopSubagent(toolUseId: string): Promise<void>
  retry(itemId: string): Promise<void>
  continueWithVariables(entered: VariableAt[]): Promise<void>
}

/** The session manager's lookups the `chats` handlers reach chats through (`SessionManager`). */
export interface ChatsManager<C extends ChatHandle> {
  /** An open chat; throws when it is closed or gone. */
  chat(chatId: ChatId): C
  /** An open chat's session; throws when the chat is closed or gone. */
  chatSession(chatId: ChatId): ChatOwner<C>
  /** An open chat, or undefined. */
  findChat(chatId: ChatId): C | undefined
  /** The session holding a chat, open or closed; throws when there is none. */
  sessionOfChat(chatId: ChatId): { reopenChat(chatId: ChatId): unknown; deleteChat(chatId: ChatId): Promise<void> }
  /** An open session; throws when it is not. */
  session(id: string): { newChat(options: NewChatOptions): { chat: C; created: boolean } }
}

/** What the `chats` handlers need from the app. */
export interface ChatsHandlersDeps<C extends ChatHandle> {
  /** The session manager; throws while the window is closed. */
  manager(): ChatsManager<C>
  /** A profile id as telemetry may carry it ('none', a starter's id or 'custom'). */
  telemetryProfile(id: string | undefined): string
  track(event: string, properties?: Record<string, string | number | boolean | undefined>): void
}

/** Main's side of `window.api.chats`: each call goes straight to the chat (or its session) it names. */
export function chatsHandlers<C extends ChatHandle>(deps: ChatsHandlersDeps<C>): Handlers<ChatsCalls> {
  const chat = (id: ChatId) => deps.manager().chat(id)
  /** A chat about to start a turn: refused while its session's folder is made again. */
  const sendingChat = (id: ChatId) => {
    const target = chat(id)
    if (deps.manager().chatSession(id).placeChanging) throw new Error('The session is still changing its environment or branch. Send again in a moment.')
    return target
  }
  return {
    // The chat counts it (`message_sent`) once it is in its transcript; a `via` outside the list (it comes from the
    // renderer; smoke calls name none) is left out.
    send: (chatId, message, via) => sendingChat(chatId).send(typeof message === 'string' ? [{ text: message }] : message, userSent(via)),
    interrupt: (chatId) => chat(chatId).interrupt(),
    configure(chatId, options) {
      const target = chat(chatId)
      if (target.configure(options)) deps.track('chat_profile_changed', { ...chatTelemetry(target.meta), profile: deps.telemetryProfile(options.profile) })
    },
    commands: (chatId) => chat(chatId).commands(),
    context: (chatId) => chat(chatId).context(),
    rename: (chatId, name) => chat(chatId).rename(name),
    create(sessionId, options) {
      const { chat: opened, created } = deps.manager().session(sessionId).newChat(options)
      if (created) {
        deps.track('chat_created', {
          ...chatTelemetry(opened.meta),
          model: options.model,
          profile: deps.telemetryProfile(options.profile)
        })
      }
      return { meta: opened.meta, created }
    },
    close(chatId, draft) {
      const target = chat(chatId)
      return deps.manager().chatSession(chatId).closeChat(target, draft === true)
    },
    reopen(chatId) {
      deps.manager().sessionOfChat(chatId).reopenChat(chatId)
    },
    delete: (chatId) => deps.manager().sessionOfChat(chatId).deleteChat(chatId),
    activate(chatId) {
      const target = chat(chatId)
      deps.manager().chatSession(chatId).activateChat(target)
    },
    get: (chatId) => deps.manager().findChat(chatId)?.state() ?? null,
    resumeQueue: (chatId) => chat(chatId).resumeQueue(),
    sendQueuedNow: (chatId, messageId) => chat(chatId).sendQueuedNow(messageId),
    removeQueued: (chatId, messageId) => chat(chatId).removeQueued(messageId),
    editQueued: (chatId, messageId, parts) => chat(chatId).editQueued(messageId, parts),
    stopBackgroundTask: (chatId, taskId) => chat(chatId).stopBackgroundTask(taskId),
    stopSubagent: (chatId, toolUseId) => chat(chatId).stopSubagent(toolUseId),
    async branch(chatId, itemId, where) {
      const source = chat(chatId)
      const branched = await deps.manager().chatSession(chatId).branchChat(source, itemId, where)
      deps.track('chat_branched', { ...chatTelemetry(branched.meta), edit: where === 'before', exact: branched.meta.branch?.note?.kind === 'exact' })
      return branched.meta
    },
    retry(chatId, itemId) {
      const target = chat(chatId)
      return target.retry(itemId).then(() => deps.track('message_retried', chatTelemetry(target.meta)))
    },
    continueWithVariables: (chatId, entered) => sendingChat(chatId).continueWithVariables(entered)
  }
}

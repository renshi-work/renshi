import { createContext, useContext, type KeyboardEvent } from 'react'
import { MAX_OPEN_CHATS } from '../../../shared/chats'
import type { Attachable } from '../../../shared/attachables'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta } from '../../../shared/core/sessions'

/**
 * Where something the user makes in the workspace (a comment, a screenshot, a recording, a comment on an
 * agent artifact) can go: the session's open chats, the one on screen by default, or a new chat. Given by
 * `WorkspacePanel`; wherever it is given, the button gets its chevron (`ChatTargetMenu`), even with one open chat,
 * since "New chat" is always a choice. Without it (null) a capture can only go to the chat on screen.
 */
export interface ChatTargets {
  chats: ChatMeta[]
  /** The chat on screen. */
  current: ChatId
  /** Shows a chat something was just added to, the caret in its composer. */
  show: (chatId: ChatId) => void
  /** Opens a chat tab for something saved attached to no chat ("New chat"): it is attached to that chat. */
  newChat: (capture: Attachable) => void
}

export const ChatTargetsContext = createContext<ChatTargets | null>(null)

export const useChatTargets = () => useContext(ChatTargetsContext)

/** Whether the default target is worth naming (its badge): only when another open chat could be meant. */
export const severalChats = (targets: ChatTargets | null): targets is ChatTargets => !!targets && targets.chats.length > 1

export const chatsFull = (targets: ChatTargets) => targets.chats.length >= MAX_OPEN_CHATS

/**
 * The keys of a field whose content goes to a chat: ⌘↵ to the default chat, ⇧⌘↵ opens the chat menu, ⌥⌘↵ to a
 * new chat. Local to the dialog or editor, like the screenshot editor's tool keys.
 */
export function chatTargetKey(e: KeyboardEvent | globalThis.KeyboardEvent): 'default' | 'menu' | 'new' | null {
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return null
  if (e.shiftKey) return 'menu'
  if (e.altKey) return 'new'
  return 'default'
}

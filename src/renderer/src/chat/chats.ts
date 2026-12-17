import { createContext, useContext } from 'react'
import type { JSONContent } from '@tiptap/react'
import type { ChatId } from '../../../shared/core/ids'

/** Badge colours by slot (the `chat-n` tokens in @renshi/design theme.css); slots past six cycle. */
const CHAT_COLORS = ['bg-chat-1', 'bg-chat-2', 'bg-chat-3', 'bg-chat-4', 'bg-chat-5', 'bg-chat-6']

export function chatColor(slot: number): string {
  return CHAT_COLORS[(Math.max(1, slot) - 1) % CHAT_COLORS.length]
}

/** Whether chat badges wear their colours (`chatsShareBrowsers`, given by `SessionView`); neutral otherwise. */
export const ChatColorsContext = createContext(true)

export const useChatColors = () => useContext(ChatColorsContext)

/**
 * Unsent drafts by chat, outside React (`Chat`'s composer): opening Settings or another session unmounts the
 * session's chats, and coming back should find the text and its pills where they were.
 */
export const drafts = new Map<ChatId, JSONContent>()

/** A blank session made again elsewhere (`sessions:reconfigure`): its new chat takes the draft. */
export function moveDraft(from: ChatId, to: ChatId) {
  const draft = drafts.get(from)
  drafts.delete(from)
  if (draft) drafts.set(to, draft)
}

const draftListeners = new Set<(chatId: ChatId, doc: JSONContent) => void>()

/** Puts a draft in a chat's composer from outside it (Edit's new chat): mounted, its editor takes it at once. */
export function putDraft(chatId: ChatId, doc: JSONContent) {
  drafts.set(chatId, doc)
  for (const listener of draftListeners) listener(chatId, doc)
}

/** Hears `putDraft` (the mounted composers). */
export function onDraftPut(listener: (chatId: ChatId, doc: JSONContent) => void): () => void {
  draftListeners.add(listener)
  return () => draftListeners.delete(listener)
}

const pageDraftListeners = new Set<(chatId: ChatId, text: string, server: string) => void>()

/** A page an MCP server shipped writes a message for the user to send (or not): its chat's composer takes it, never sends it. */
export function putPageDraft(chatId: ChatId, text: string, server: string) {
  for (const listener of pageDraftListeners) listener(chatId, text, server)
}

/** Hears `putPageDraft` (the mounted composers). */
export function onPageDraft(listener: (chatId: ChatId, text: string, server: string) => void): () => void {
  pageDraftListeners.add(listener)
  return () => pageDraftListeners.delete(listener)
}

import type { ChatId } from '../../../shared/core/ids'
import type { AppObject } from '../shared'
import type { SessionAppItems } from './session-items'

/** A part of a message as core's `MessagePart` (a feature does not import core's transcript, which reaches other features). */
export type OwnPart = { text: string } | { artifactId: string }

/** What Ask agent needs of the sessions (`AppsHandlersHost`'s). */
export interface AskHost {
  sessionApps(chatId: ChatId): Pick<SessionAppItems, 'attach'>
  sendOwn(chatId: ChatId, parts: OwnPart[]): Promise<void>
}

/**
 * Ask agent's message (SDK 1.6): the item's pill, then the user's words, sent in that chat on their own (`Chat.sendOwn`).
 * An item that is a file is refused: Attach to chat hands files over.
 */
export async function askAgent(host: AskHost, chatId: ChatId, object: AppObject | null, prompt: string): Promise<void> {
  const words = prompt.trim()
  if (!object && !words) throw new Error('Write a message or attach something first.')
  if (object?.file) throw new Error('Ask agent does not take a file: attach it to the chat.')
  const item = object ? host.sessionApps(chatId).attach(chatId, object, undefined, { draft: false }) : undefined
  await host.sendOwn(chatId, [...(item ? [{ artifactId: item }] : []), ...(words ? [{ text: item ? ` ${words}` : words }] : [])])
}

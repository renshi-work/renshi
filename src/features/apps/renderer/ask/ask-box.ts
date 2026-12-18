import type { AppObject } from '../../shared'
import type { FrameAsked, FrameChat } from '../../shared/frame'
import type { FrameAsk } from '../host/frame-host'

/** Where Ask agent sends: a chat in progress (its id), or a new session. */
export type AskTarget = string | 'new'

/** The chat last sent to, for the next box with no chat beside its page (kept on this computer). */
export const LAST_TARGET_KEY = 'renshi:ask-target'

export function lastTarget(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string | null {
  try {
    return storage?.getItem(LAST_TARGET_KEY) ?? null
  } catch {
    return null
  }
}

export function rememberTarget(target: AskTarget, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  if (target === 'new') return
  try {
    storage?.setItem(LAST_TARGET_KEY, target)
  } catch {
    // Storage unavailable: the next box starts on the chat beside its page, or New session.
  }
}

/**
 * Where the box sends at first: the chat beside the page (its session's chat on screen, else its first in progress),
 * else the chat last sent to while still in progress, else a new session.
 */
export function defaultTarget(chats: readonly FrameChat[], sessionId: string | undefined, last: string | null): AskTarget {
  const beside = sessionId ? (chats.find((c) => c.session === sessionId && c.onScreen) ?? chats.find((c) => c.session === sessionId)) : undefined
  if (beside) return beside.id
  if (last && chats.some((c) => c.id === last)) return last
  return 'new'
}

/** What a key in the box's field does: Enter sends, ⌘Enter (Ctrl+Enter) to a new session, ⇧Enter a new line, Esc closes. */
export function askKey(e: { key: string; shiftKey: boolean; metaKey?: boolean; ctrlKey?: boolean; isComposing?: boolean }, mac: boolean): 'send' | 'sendNew' | 'close' | null {
  if (e.isComposing) return null
  if (e.key === 'Escape') return 'close'
  if (e.key !== 'Enter' || e.shiftKey) return null
  return (mac ? e.metaKey : e.ctrlKey) ? 'sendNew' : 'send'
}

/** Something to send: words, or the item alone. */
export const canAsk = (text: string, withItem: boolean) => withItem || !!text.trim()

/** What sending needs of Renshi (App's actions, main's `apps.ask`). */
export interface AskPorts {
  /** `apps.ask`: the words with the item, in that chat, on their own (queued while it works). */
  ask(chat: string, object: AppObject | null, prompt: string): Promise<void>
  /** A new session with the item and the words, sent at once (`startFromApp`): its id, undefined when dismissed. */
  start(objects: AppObject[], options: { prompt: string; send: true }): Promise<string | undefined>
  /** The chat a new session opened on. */
  activeChat(session: string): string | undefined
}

/**
 * Sends Ask agent's words (and the item, unless its pill was removed) where the box says: a chat in progress, or a new
 * session. The chat it went to; null when nothing went (a new session dismissed at its project picker).
 */
export async function sendAsk(ports: AskPorts, ask: Pick<FrameAsk, 'item'>, target: AskTarget, chats: readonly FrameChat[], text: string, withItem: boolean): Promise<FrameAsked | null> {
  const object = withItem ? await ask.item() : null
  const prompt = text.trim()
  if (target === 'new') {
    const session = await ports.start(object ? [object] : [], { prompt, send: true })
    return session ? { session, chat: ports.activeChat(session) ?? '' } : null
  }
  const chat = chats.find((c) => c.id === target)
  if (!chat) throw new Error('That chat is no longer in progress.')
  await ports.ask(chat.id, object, prompt)
  rememberTarget(chat.id)
  return { session: chat.session, chat: chat.id }
}

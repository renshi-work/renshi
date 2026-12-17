import { createContext, useContext, type ReactNode } from 'react'
import type { Draft, DraftKind, Person } from '../types'

/**
 * Writing: a reply under the message it answers (`InlineReply`), popped out or new in windows docked at the bottom
 * right (`ComposeDock`), minimised to bars there. The conversation and the list start them through `useCompose`.
 * (A first stand-in: the writing parts replace it.)
 */
export interface Compose {
  /** New message, in a docked window. */
  newMessage(options?: { to?: Person[] }): void
  /** A reply, reply to all or forward of a message, under it (in its conversation). */
  reply(kind: Exclude<DraftKind, 'new'>, message: number, thread: string): void
  /** A draft from the mailbox's Drafts, to go on with. */
  editDraft(message: number): void
  /** The reply being written under a conversation, if any. */
  replyIn(thread: string): Draft | undefined
}

const ComposeContext = createContext<Compose | null>(null)

export function useCompose(): Compose {
  const found = useContext(ComposeContext)
  if (!found) throw new Error('useCompose outside ComposeProvider')
  return found
}

export function ComposeProvider({ children }: { children: ReactNode }) {
  const value: Compose = { newMessage: () => {}, reply: () => {}, editDraft: () => {}, replyIn: () => undefined }
  return <ComposeContext.Provider value={value}>{children}</ComposeContext.Provider>
}

/** The windows and bars of what is being written, bottom right. */
export function ComposeDock() {
  return null
}

/** The reply being written under the last message of a conversation, in the reply row's place. */
export function InlineReply(_props: { thread: string }) {
  return null
}

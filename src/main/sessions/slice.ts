import type { Attachable } from '../../shared/attachables'
import type { ChatId } from '../../shared/core/ids'

/**
 * A feature's part of a session (`session.<feature>`, restructure plan decision 6), as the session sees it: the moments
 * it may react to. Session keeps them in `slices`, built in its constructor before its chats load and before the
 * load-time sweep, and calls each hook in that order without knowing which feature it is.
 */
export interface SessionSlice {
  /** An attachable left the session's ledger (any kind: a slice checks its own). Runs before it leaves the chats' drafts and its folder is removed. */
  deleted?(attachable: Attachable): void
  /** A chat's message is about to go out carrying these attachables (before it enters the transcript). One put in another's place (a copy, same id) goes in the message instead. */
  beforeSend?(chatId: ChatId, attachables: Attachable[]): void
  /** A Catch-up note for the chat's message going out (after `beforeSend`), each one once; undefined when there is none. */
  note?(chatId: ChatId): string | undefined
  /** A chat's turn ended (Stop and errors included). */
  turnEnded?(chatId: ChatId): void
  /** A chat was closed or deleted (its agent and browsers are gone already). */
  chatClosed?(chatId: ChatId): void
  /** A draft became its session (`SessionDrafts.place`): saved, in its own folder; what waited for that folder is written now. */
  placed?(): void
  /** Something of this slice keeps the session from being blank (a launch would delete it). */
  blocksBlank?(): boolean
  /** The session is deleted or the app quits. */
  dispose?(): void
}

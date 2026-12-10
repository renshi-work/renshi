import type { SharedKind } from '../../../shared/attachables/kind'
import { quoteTitle } from './quotes'
import type { TranscriptQuote } from './types'

export const isQuote = (a: { kind: string }): a is TranscriptQuote => a.kind === 'quote'

/**
 * A reply on a passage of the chat, as every process sees it: single-use (one message) and chat-bound, since the
 * passage is in that chat's transcript only.
 */
export const quoteSharedKind: SharedKind<TranscriptQuote> = {
  title: (a) => quoteTitle(a),
  singleUse: true,
  chatBound: true,
  recordsChat: true,
  movesWithSession: false
}

/** The quotes feature's types: a reply on a passage of the chat's own transcript. */
import type { ChatId } from '../../../shared/core/ids'

/** Where a quoted passage of the transcript came from: `mixed` when it spans items of different kinds. */
export type QuoteSource = 'agent' | 'user' | 'tool' | 'mixed'

/**
 * A passage of the chat's own transcript the user replies to, with their comment: the pill in the
 * composer. It goes out with one message, like a FileRef; editable (the comment) until then.
 */
export interface TranscriptQuote {
  kind: 'quote'
  id: string
  /** Holds quote.json, the same data. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was attached in (always the chat the passage is in). */
  capturedIn?: ChatId
  /** The transcript item the selection starts in. */
  itemId: string
  source: QuoteSource
  /** With `source` 'tool': the tool's name. */
  tool?: string
  /** The selected text, normalised (`normaliseQuote`). */
  quote: string
  comment: string
}

/** What the renderer gives for a new quote (`quotes.add`). */
export type QuoteInput = Pick<TranscriptQuote, 'itemId' | 'source' | 'tool' | 'quote' | 'comment'>

import { defineContract } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { QuoteInput } from './types'

export type * from './types'
export { isQuote, quoteSharedKind } from './kind'
export { QUOTE_COMMENT_MAX_CHARS, QUOTE_MAX_CHARS, normaliseQuote, quoteTitle } from './quotes'

/** What the renderer asks of main about replies on a passage of a chat: `window.api.quotes`. */
export interface QuotesCalls {
  /** A passage of the chat's transcript with the user's comment, attached to its next message: the new Attachable's id. */
  add(chatId: ChatId, input: QuoteInput): Promise<string>
  /** Changes an unsent quote's comment; refused once sent or from another chat. */
  update(chatId: ChatId, artifactId: string, comment: string): Promise<void>
}

export const quotesContract = defineContract<QuotesCalls>('quotes', {
  calls: { add: 'invoke', update: 'invoke' }
})

import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { QuoteSource, QuotesCalls } from '../shared'
import type { SessionQuotes } from './slice'

/** What the IPC handlers need from the app. */
export interface QuotesHandlersDeps {
  /** The quotes of the session an open chat is in (throws when the chat is closed or gone). */
  chatQuotes(chatId: ChatId): SessionQuotes
  /** A reply was added, from a passage of this kind (the checked source, never a value the renderer made up). */
  added(source: QuoteSource): void
}

/** Main's side of `window.api.quotes`. */
export function quotesHandlers(deps: QuotesHandlersDeps): Handlers<QuotesCalls> {
  return {
    add(chatId, input) {
      const { id, source } = deps.chatQuotes(chatId).add(chatId, input)
      deps.added(source)
      return id
    },
    update: (chatId, artifactId, comment) => deps.chatQuotes(chatId).update(chatId, artifactId, comment)
  }
}

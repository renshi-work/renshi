/** The Quotes feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionQuotes, type QuotesHost, type QuotesLedger } from './slice'
export { quotesHandlers, type QuotesHandlersDeps } from './handlers'
export { quoteKind } from './kind'
export { quotePrompt } from './quotes'

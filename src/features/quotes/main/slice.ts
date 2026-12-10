import { randomUUID } from 'node:crypto'
import type { ChatId } from '../../../shared/core/ids'
import type { AttachablesView } from '../../../main/attachables/kind'
import { isQuote, type QuoteInput, type TranscriptQuote } from '../shared'
import { checkedComment, checkedQuote, writeQuote } from './quotes'

/** What a session's quotes need from the session. */
export interface QuotesHost {
  /** The session's quotes among its other Attachables (the core ledger's view, seen through `quote`). */
  attachables: QuotesLedger
}

/** The session's Attachables of kind `quote`; `folder` = <session files folder>/quotes/<time>-<id>. */
export type QuotesLedger = Pick<AttachablesView<TranscriptQuote>, 'add' | 'changed' | 'require' | 'replace' | 'wasSent' | 'folder'>

/** Replies on passages of a session's chats (`session.quotes`): each one a `quote` going out with one message of its chat. */
export class SessionQuotes {
  constructor(private host: QuotesHost) {}

  /** A passage of `chatId`'s transcript with the user's comment, going out with its next message. */
  add(chatId: ChatId, input: QuoteInput): TranscriptQuote {
    const checked = checkedQuote(input)
    const ledger = this.host.attachables
    const id = randomUUID()
    const createdAt = Date.now()
    const quote: TranscriptQuote = { kind: 'quote', id, dir: ledger.folder('quote', id, createdAt), createdAt, ...checked, capturedIn: chatId }
    writeQuote(quote)
    ledger.add(quote, chatId)
    ledger.changed()
    return quote
  }

  /** A new comment on one of `chatId`'s quotes no message carried yet; once sent it stays as it went. */
  update(chatId: ChatId, id: string, comment: string) {
    const ledger = this.host.attachables
    const current = ledger.require(id)
    if (!isQuote(current) || current.capturedIn !== chatId) throw new Error('That is not a reply in this chat.')
    if (ledger.wasSent(current)) throw new Error('That reply has been sent already.')
    const updated: TranscriptQuote = { ...current, comment: checkedComment(comment) }
    writeQuote(updated)
    ledger.replace(current, updated)
    ledger.changed()
  }
}

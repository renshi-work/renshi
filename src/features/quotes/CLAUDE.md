# Quotes

Replies on a passage of the chat: the user selects text of the chat's own transcript, writes a comment, and both go
to the agent with the next message as a **TranscriptQuote** (kind `quote`). Design of the selection UI: the chat's
transcript (`src/renderer/src/chat/transcript/CLAUDE.md`, Replies on a passage).

## Behaviour

- Single-use and chat-bound: swept when taken off unsent, and its pill pasted into another chat, or once sent, is
  only words. Same chat only: the passage must be in the chat the reply goes to.
- Its pill is titled by the comment (cut at 40 characters, `quoteTitle`), hover = `QuoteAttachmentDetails` (the
  passage, then the comment). A click is the chat's own (`Chat` intercepts `isQuote` before the kind's `open`): an
  unsent one's comment is edited beside its pill, a sent one's passage is shown in the transcript. Never in a tab,
  the paperclip or @.
- The agent reads "Part of your earlier answer" / "of the user's earlier message" / "of the output of the
  `‹tool›` call" / "of the conversation", the passage as `> ` lines, then the comment (`quotePrompt`).
- Telemetry `quote_added` with its checked `source` (agent / user / tool / mixed), never the text.

## Seams

- `shared/`: `TranscriptQuote`, `QuoteSource`, `QuoteInput`, `quoteSharedKind` / `isQuote`, `normaliseQuote` (line
  ends, blank lines, cut at `QUOTE_MAX_CHARS`), `quoteTitle`, and the IPC contract `quotesContract`
  (`window.api.quotes`, in `CONTRACTS`, all `invoke`): `add(chatId, input)` → the new id, `update(chatId, id, comment)`
  (refused once sent or from another chat).
- `main/SessionQuotes` (`session.quotes`), behind `QuotesHost`: the ledger seen through `quote` (`QuotesLedger`); each
  quote's `quote.json` in `quotes/` of the session's files folder. `checkedQuote` / `checkedComment` check what the
  renderer sent (a comment is required). `quotesHandlers` is registered by `main/index.ts`.
- `main/` kind: `quoteKind` (folder `quotes`, `quotePrompt`, its folder in the file manager).
- `renderer/`: `quoteRendererKind` (label "Reply", no paperclip, no @), `quotesClient`.

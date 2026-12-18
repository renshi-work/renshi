# Mail: the agent

Mail's tools for the agent and its pages in a chat (`../CLAUDE.md` for the rest).

## Tools

- `mcp/mail.ts` (`renshi.mcp.mail`): `list_mailboxes`, `search_mail` (page `/agent/list`), `list_conversations` (a
  set's, thread ids' or a query's rest: `{ set }`, `{ threads }` or `{ query, except? }`, what `items.ts` hands over),
  `read_conversation` (both `untrusted`), `draft_replies` (page `/agent/review`, recipients from the thread, never the
  agent's; HTML through `mailHtml`), `update_draft` (text and subject, on the revision read),
  `archive`/`move`/`label` (from the Inbox, or `from`) and `mark_read`/`star` (page `/agent/action`; over 5 conversations
  and not asked: pending until Confirm), `send_draft` (`asks: 'always'`; restates every recipient, the subject and the
  revision, refused if any differs or the draft is still open in a review), `review_status`. Skill:
  `skills/reply-batch`.
- Pictures: the agent adds none (`mailHtml` gets no Content-ID for `draft_replies`). `update_draft` may keep the user's:
  its HTML keeps an `<img src="cid:…">` of the draft's own (`draftPictures`), which `review_status` lists after the text,
  where a picture reads `[image: alt]` (as in `read_conversation`); a new text without them drops them from what goes.
- Signatures: a draft of `draft_replies` ends with its mailbox's default signature block (`signatureBlockHtml`, its
  pictures the draft's). The agent never writes or reads it: `update_draft` keeps the block after the new text
  (`splitSignatureBlock`; `mailHtml` would drop it), `review_status` gives the text without it (`draftWords`). A
  draft from before the blocks: its trailing v1 `<p class="signature">` (`v1SignatureOf`) is kept and left out alike.
- The pages' own (`visibility: ['app']`, never listed to the agent, the user's press is the approval):
  `confirm_action({ action, confirm })`, `undo_action({ action })`, `review_step({ set, thread, step })` (skip, keep
  for pages opened before Skip kept the draft, archive with its Undo token, revert, reopen after that Undo), `send_reviewed({ set, thread, draft, revision })`,
  `undo_send({ set, thread })`. Every send is held for Undo (`compose/CLAUDE.md`, Sending): `send_draft` tells the agent
  when it goes, `review_status` says `sending` (and counts it so), and only the user undoes it (here, or in Mail).
- The pages' reads are `readOnly` page tools (`page_set`, `page_action`, `page_draft`, `page_conversation`, `page_body`,
  `page_mailboxes`, `page_prefs`): in a chat a server.ts `call` waits for a press. `agent/tools.ts` `useReads` picks
  them in a chat, server.ts in Mail. The review saves 1 s after a key (`REVIEW_SAVE_MS`): a page's own write is refused
  5 s after the last one (still to save then, at Send's press).
- A mailbox is named to the agent as on the pages (`mailboxLabel`); `list_mailboxes` gives its name in Mail with the
  address, and `mailbox` takes an id, an address or a name only one mailbox has. Mail's prefs (names, signatures,
  colours, images) are the user's, set in its Settings: no tool of the agent changes them (`page_prefs` reads them).
- `agent-sets.ts` keeps the sets (`/set/<id>`, 30 days) and actions, so the pages show them after a reload; a sent draft
  marks its items `sent`. A review's items say who wrote and the last message received (`lists.ts` `receivedOf`, from
  the copy): never the user's draft or reply, nor a mailbox's own address.

## Pages

- Routes in `routes.tsx` (each tool's `page` is one of them): compact, no `MailShell`, laid out by `@container`. Each
  draws from `useToolCall()`'s saved data and the live set, action and drafts (`agentSet`, `agentAction`, `draftOf`),
  never running the tool again, and tells the agent where it stands with `chat.setContext` (`data.ts`, pure).
- `tools.ts`: the page-only tools, typed from `mcp/mail.ts` (`AppMcpServers`).
- Open in Mail (`/set/<id>`) is the tool answer's `open`, in Renshi's header over the page: no page draws its own.
- `/agent/list` (`list.tsx`, Conversations): rows with Archive, Mark as read, Open (`actOnConversations`, wherever they
  live), Draft the replies (a chat message).
- `/agent/review` (`review.tsx`, Reply review): from two replies a top row ("2 of 5", a mark each, the last step's Undo
  or a reply not sent, ‹ ›); the email folded with `reading.tsx`, who and what said there only (a To line when more
  than the sender, `recipientsLine`); the draft in `MailEditor` in a field; Send ⌘↵, Skip (a batch's, S: the draft
  saved in Drafts), Archive (E), Ask for changes (the row becomes the field, sent to the chat), `savedText` at the end;
  the agent's new version as a word diff (`diff.ts`) to Keep or Revert. After Send, one reply's row is the countdown
  (`held.tsx` `SendingBar`), then one line; the summary says it in words (`tallyText`), a line each with Open, Review or
  Undo.
- `/agent/action` (`action.tsx`, Confirm): "Archive 12 conversations?", the first 5, the button and Cancel, then Undo;
  done at once at 5 or fewer, which its context says ("done", not "the user confirmed").
- `/set/<id>` (`set.tsx`): Open in Mail leaves the frame for it: `AgentSetBar`, the set's rows, its drafts marked, "No
  longer in this mailbox", 404 once expired. It is a list of its own, not `MailShell` on the set.
- A conversation opens at `/m/<account>/inbox/<thread>` (with one mailbox v1's `/inbox/<thread>`). Mailbox marks come
  from `parts.tsx`'s `useMailboxes` (empty with one mailbox) over `shell.tsx`'s.

# Mail, next: several mailboxes and an agent that helps

Status: questions 1–5 answered on 2026-12-17 (below); the rich text bar being drawn. Nothing here is built. Mail v1 is `mail-app-plan.md` (built, #101).
The screens: "Mail, next" on claude.ai, https://claude.ai/artifact/4MTZvS5sH2Ru7M2DKUcuDB (23 screens, 7 rows);
this file is the written half.

## What we heard

1. Several mailboxes.
2. The agent helps with mail: in the chat (process a batch: see, edit, ask the agent to change, send), and in Mail
   itself (help while writing a reply).
3. Selecting several conversations is slow and unclear: it should take one move per row, and be easy to undo.
4. Handing what I am looking at (a selection, a search) to the agent should be one move.
5. Should the agent drive Mail's screen, or show its results in the chat with a way to open them in Mail?

## What exists today (rc, 85bc28a)

- One installation is one mailbox. A second one is a second installation ("Mail 2"): its own process, database,
  sidebar view and notifications. Nothing sees across them.
- Selecting: a click opens; ⌘-click toggles; ⇧-click adds a range (never removes); X or the Select button turns on
  checkboxes. No checkbox on hover. "Select all" covers the loaded rows only. Dragging a selected row drags that row
  alone. Attach for a selection is only in ⌘K and in the side pane (hidden when narrow).
- To the agent, a selection is one item, "N conversations", with full text up to 10. A search cannot be attached.
  `current_app_page` gives the agent the page's path (with `?q=`), only for a page open in a session's workspace.
- Mail gives the agent no tools: it cannot search, draft or send. The framework can (Testing uses it: own tools,
  skills, `asks`, `forAgent`).
- In the chat, an app's own tool has no rich result: a thumbnail row and one "Open" button. Pages that MCP servers ship
  (MCP Apps) do show, but an installed app's own tools cannot ship one, and a page cannot add to what the agent knows.
- An app page has no access to a model: help in the reply editor is impossible today.

## What others do (research, 2026-12-17)

- **MCP Apps** (SEP-1865, ext-apps 2.x, same wire as the 1.7.5 we host) is the standard: ChatGPT (the Apps SDK is now
  "legacy, use MCP Apps"), Claude, VS Code, Goose. What we need from it: a tool names a `ui://` page; the page calls
  tools hidden from the model (`visibility: ["app"]`), so **a click is the approval**; `ui/message` (a follow-up
  turn); `ui/update-model-context` (what the page shows, without a message); app-registered tools (the agent acts on an
  open page). A2UI 1.0 (Google, declarative) and AG-UI (needs us to own the agent loop) fit less: our agents are
  outside CLIs.
- **Email apps:** Superhuman (drafts waiting on each email that needs a reply, ⌘J "write with AI" at the cursor,
  rewrite chips with Accept / Retry, Ask AI beside the inbox), Shortwave (the assistant knows "this email", "these";
  "organise my inbox" proposes grouped actions to confirm), Gmail (suggested replies to approve), Outlook Copilot
  (remembers the list it showed: "the second one"; confirms above 5 emails), Notion Mail (rewrites as an inline diff;
  closed in Sep 2026, saying most users worked their mail through the agent), Fyxer (drafts land in the real Drafts;
  only for short replies, long ones cost more than they save).
- **Mobbin:** Notion Mail's mailbox switcher; ClickUp's and Dovetail's floating "N selected" bar; Superhuman's
  inline AI edit; Notion's rewrite diff; Strut's and Spellbook's selection-as-chip in an assistant; Calendly's and
  Rox's draft card in a chat; Relevance AI's approval queue; ClassDojo's one-at-a-time review. No reference for a
  unified inbox that marks each row's mailbox: ours to design.

## Direction (to agree)

### 1. Several mailboxes in one Mail

One Mail holds several mailboxes. The sidebar starts with **All inboxes**, then each mailbox with its folders. A row
shows its mailbox (a coloured initial) only when there are several. A reply goes from the mailbox the email came to;
New message has a From. Search covers all mailboxes, or one. Settings → Mailboxes lists them, with their state
(syncing, password refused) and Add mailbox (today's sign-in).

Needs: keys that repeat per mailbox in one installation (today keys are flat per installation). Today's
"one installation each" users are moved into one Mail.

### 2. Selecting

- On hover, the row's lead (unread dot or avatar) becomes a checkbox. A click on it selects, without opening.
- Once one row is selected, every row shows its checkbox; a click anywhere on a row then toggles it. ⇧-click selects or
  clears the range to the anchor, as the anchor is. X, and ⇧J/⇧K extend from the keyboard.
- A **selection bar** floats at the bottom of the list: "12 selected", Select all 248 that match, Show only selected
  (to review and untick), Clear, then Archive, Delete, Move, Read, ⋯, and **Ask agent** (the filled button).
- Dragging a selected row drags the selection. Esc clears.

### 3. Handing what is on screen to the agent

- An app page **declares what is on screen** (like `useCommands`): the open conversation, the selection, or the
  search. Renshi then offers it where a chat is: the chat box shows a suggestion chip, "Mail · 12 selected" (dotted,
  one click to add, it never adds itself).
- **Ask agent** (selection bar, conversation toolbar, ⌘J anywhere in Mail) opens a small ask box over Mail with the
  context already in it as a chip; Enter sends to the session's chat or starts one. Same chat target menu as today.
- A **search is attachable**: "Search: from:acme invoice · 23 conversations". The agent gets the query, the count and
  the first rows, and Mail's tools to read the rest. Large selections work the same way (no 10 limit).
- The chip is a snapshot at send time, and says so in its card ("as of 14:02").

### 4. Mail in the chat

- Mail brings **tools** to the agent: search, read a conversation, draft a reply (saved as a real draft), archive /
  label / move, send. Writing tools ask (`asks`); sending from the agent asks every time.
- Mail's tools ship **pages** (MCP Apps, `ui://`, drawn with Mail's own look), shown in the chat as an interactive
  result:
  - **Conversations**: a compact list with per-row actions and Open in Mail.
  - **Reply review**: the batch, one conversation at a time: the email (folded), the agent's draft, editable in place;
    Send, Save draft, Skip, Archive; "Change…" to tell the agent what to change, the change shown as a diff. Progress
    "3 of 8 · 2 sent · 1 kept". Send is a page-only tool: the click is the approval.
  - **Confirm**: an action on more than 5 conversations is a card to confirm, with Undo after.
- The drafts are **real drafts in the mailbox**: the batch survives a reloaded chat, is in Mail's Drafts and on the
  phone.
- Framework: own tools may name a page; for an installed app's own pages, allow `ui/update-model-context` (the page
  says "on 3 of 8, draft edited"), which an outside server's page still may not.

### 5. Help while writing, in Mail

- **⌘J** in the editor: "Tell the agent what to write" at the cursor; the text arrives in place, marked, with Accept /
  Retry / Discard.
- **Select text** → a small bar: Shorter, Clearer, Friendlier, Fix, Translate, and a free instruction. The change shows
  as a diff.
- **Draft ready**: an email that needs a short reply can carry a draft prepared by the agent ("Draft ready" on the row,
  in the reply box when opened). Off by default, per mailbox.
- Needs a new power: an app asks a model for text (one quiet turn of the user's chosen agent, no tools, the email
  fenced). See question 2.

### 5b. Rich text, and one bar on selected text

Asked on 2026-12-17: rich text when writing, with the AI bar on selected text thought through with it.

Today the editor is Renshi's Notes editor (TipTap): it already writes HTML (sent with a plain-text copy), and has a
bar on selected text (bold, italic, underline, strike, code, link), Markdown shortcuts and a "/" menu (lists, quote).
None of it shows until text is selected or "/" typed, ⌘B is Renshi's sidebar, and the menus are a notepad's (code,
tables), not a mail's.

- A **formatting row** in the reply and the new message, beside Send: bold, italic, underline, link, bulleted and
  numbered lists, quote, clear formatting; text size and colour under ⋯. Hidden behind an "Aa" toggle when narrow.
- **One bar on selected text**, not two: the marks and Link first, then **Ask agent ✦** (Shorter, Clearer, Friendlier,
  Fix, Translate, and a free instruction), which opens below the bar in place. The diff and Accept / Retry / Discard
  take the bar's place while a rewrite is shown.
- A rewrite keeps the formatting of the text it changes (bold stays bold, a list stays a list).
- The mail menus drop code and tables. Pasted rich text keeps its formatting; "Paste as plain text" (⇧⌘V) is offered.

### 6. Does the agent drive Mail's screen?

No, by default. The agent shows its results in the chat, and every result has **Open in Mail**: Mail opens in the
session's workspace on exactly that set ("From the agent: 8 conversations", with a bar to go back to the inbox), drafts
in place. The agent may open a Mail page beside the chat (today's `open_app_page`), never move the page the user is
on. Later, if wanted: tools the open page registers (MCP Apps app-registered tools: filter, select), each asked.

## Questions

| | Question | Proposal |
|---|---|---|
| 1 | Several mailboxes: one Mail with several, or one installation each with a shared "All inboxes"? | **Agreed:** one Mail holds several mailboxes, and Mail can still be installed several times, each installation with its own mailboxes. |
| 2 | Help in the editor: which model writes? | **Agreed:** the agent the user picks in Mail's settings (default: Renshi's default), one quiet turn, no tools. |
| 3 | Does the agent drive the Mail page? | **Agreed:** no; chat first, Open in Mail. Page tools later. |
| 4 | Agent's drafts: real drafts on the server? | **Agreed:** yes. |
| 5 | Drafts prepared ahead ("Draft ready")? | **Agreed:** in the direction, off by default; built after the rest. |

Raised by the design, with its proposal:

| | Question | Proposal |
|---|---|---|
| 6 | Where does the selection bar float? It is wider than the list. | Over the list and the reader together; two lines when narrow. |
| 7 | Where does a row's mailbox initial sit? | Before the time, fixed width, so the lead stays the dot or checkbox. |
| 8 | An unticked row in "Show only selected"? | Stays, dimmed, until the view is left. |
| 9 | A skipped conversation in a reply review? | Its draft stays in Drafts, "Draft ready" in Mail. |
| 10 | Ask agent or Attach to chat in the conversation toolbar? | Ask agent replaces it, same target menu. |
| 11 | Undo after Send from the chat? | A 20 s delayed send; needs deciding with "undo after sending" (not in v1). |
| 12 | A mailbox whose password was refused, as From? | Listed, not selectable. |
| 13 | Which mailbox does New message use? | A Default mark in Settings → Mailboxes. |

## Next

1. Agree the direction on the screens.
2. A plan per part (framework powers first: per-mailbox keys, what is on screen, own tools with pages, a model for
   apps), then the full design of every state, then the build.

# Transcript

`transcript.ts` cuts a chat's items into turns and names tool calls; the components here draw them inside `Chat.tsx`.
The tool vocabulary the runners name rows by is `features/agents/shared`.

## Turns

- `groupTurns` cuts the items into turns, from one user message to the next (a `resumed` notice, "Set: A, B", opens one
  too: `Turn.opening`, drawn first, never folded; a `told` one, "Updated for the agent: …", stays in sight under it). Main closes each turn with one `turn-end`
  item (end time, `stopped` by Stop; never shown; Claude's CLI ending between turns adds no second one). Stop before
  the agent got the message (setup script, work items) ends the turn unsent; calls cut off by Stop are marked
  `stopped` on the tool item and are not failures.
- Turns are reused while their items are unchanged (`groupTurns`' cache); `TranscriptView` (the thread), `TurnFold`,
  `TurnTimeline`, the messages and `MarkdownContent` are memoized, with stable callbacks from `ChatView`
  (`useStableCallback`). `TranscriptView` reads the chat's items itself (`ChatView` never does), so a key re-renders the
  composer only, and a streamed item the streaming chat's thread and live turn only (finished turns skip).
- A subagent's calls are tool items with `parent` (the call that started it: Claude's `parent_tool_use_id`, Copilot's
  `agentId` mapped through `subagent.started`). `groupTurns` keeps them out of the timeline and gives them to their
  parent's entry (`children`), in its turn even when they come after it ended (a subagent sent to the background);
  `SubagentRow` shows type · task, calls and time, the call it is on while closed, its calls and report when open. The
  count of running ones is the composer's `BackgroundStrip`.

## Timeline and fold

- The live turn (the last, while running) grows its `TurnTimeline`: `ToolCallRow`s, back-to-back browser calls as one
  `BrowserStepsRow`, the text between calls as `AgentNote`s, set like an answer (same colour, size and width). Rows and
  notes use the thread's text size.
- A row says what the call did: a shell call's own description (`toolIntent`), else its command; files by name and
  folder (`fileLabel`; Codex's "Edit files" lists each; the full path is in the expanded input); a search's pattern
  then `in <folder>`; other targets through `shortPath` (relative to the worktree, else `~/`). The asking call's row
  shows the answers the user gave ("Asked 3 questions · Scope: …"; the card is the composer's `AskCard`).
- What Renshi did before the agent had a session's first message (`Turn.preparation`: "New branch", then "Setup script")
  stays in sight under that message, the script's failure notice under its row, not counted as calls; no "Working for" while it runs.
- Outside the fold, live or finished: what the agent said before its first call (`lead`) and error notices (with their `note`: the agent is newer than tested); a finished
  turn also keeps its answer (the assistant items after its last call). The rest folds into `TurnFold` when it holds
  two items or a note (`turnFolds`, the same rule live, so the block keeps its shape when the turn ends).
- A live turn keeps everything after its first call in the fold, messages after the latest call included (another
  call may follow; they do not count for folding), so the thread never moves a message into the fold. A turn with no
  call yet streams its answer outside, where it stays as the `lead` once a call comes.
- Summaries (`turnSummary`): finished, "Worked for 2m 13s · 15 tool calls (2 failed)" or "Stopped after …" (calls of
  every kind, notes not counted); live, "15 tool calls (2 failed)", and while closed only the latest note and the
  call it is on now under it (`liveTail`; a browser group is one row). The time runs on the
  `WorkingIndicator` below ("Working for 1m 56s", from the turn's start).
- Images a tool returned (`tool-images.ts`, `ToolImages.tsx`; `toolImagePlace` says where): a row of thumbnails per MCP
  tool under the work, four then "+N", a block of its own in the same element live and finished, so none loads again;
  else in the opened call's Output. Their boxes are sized before they load.
- Folds start closed, each remembered by turn id (live and finished alike); the "Expand tool calls" setting opens
  folds as well as rows.

## Message actions

`MessageActions.tsx`.
- A row of icons under a message, shown on hover or focus, its height always kept, each named by a tooltip (its label): a user message Copy
  and Edit; a finished answer Copy (Markdown, with HTML for rich editors) and New chat from here; a stopped or failed
  turn Retry, and a failed one "Report this…" (Send feedback about its errors, when the build can send it). None while the turn is live. Right-click gives the same, named, after "Copy selection"; notes, error
  notices ("Copy error"), rows (`toolCopies`: command, path, URL or input, then output) and subagents ("Copy report")
  have the menu only. The palette: "Copy last answer", "New chat from last answer" (`lastAnswer`).
- Edit opens a branch one message earlier and puts the message's words and attachments in its composer (`putDraft`
  in `chats.ts`). A branch's copied turns are dimmed, then "Branched from ‹chat›" links to the source. Main's side:
  `src/main/chats/CLAUDE.md`, Retry and branches.

## Turn rail

- The thread has no scroll bar (`scrollbar-none` on the chat's viewport only). `TurnRail` sits in its right margin:
  one tick per message the user sent (`turn-rail.ts`: `railTurns`, `railTicks` 8 px apart down to 4, then one tick
  for several), the turn on screen (`turnOnScreen`) marked; shown from two messages while the thread scrolls, under the
  workspace's launcher (`data-slot="workspace-launcher"`). A wheel on it scrolls the thread.
- Pointing at it 150 ms, Enter, Space or a letter on it, or Go to Turn opens the list (`Popover` + `Command`): the
  messages as Copy writes them (`userMessageText`), a search (`searchTurns`: every word, any case, marked), ↑ ↓ Enter;
  it takes the keyboard (the caret in its search, a click on the open list's rail too) and gives it back on close.
  Focused, ↑ ↓ step turns (`stepTarget`), Esc goes to the composer. A turn too near the end to reach the top takes the
  thread to its end (`placeTurn`): the scroller's own jump would add blank room under it, dropped at the next scroll.

## Replies on a passage

The kind, its prompt and its IPC: `src/features/quotes/CLAUDE.md`.
- Any text of the chat's own transcript can be quoted: answers, notes, the user's messages, tool and subagent rows,
  each marked by `quoteMark` (`data-transcript-item` / `data-transcript-source` / `data-tool`); buttons, pills and
  `data-quote-skip` never count (`transcript-quote.ts`: `rangeText` reads a laid-out copy with `innerText`).
- `useTranscriptSelection` follows the selection; `TranscriptQuoteMenu` floats "Reply" at its caret (`caretRef`: above the
  first line when selected upward, below the last otherwise; `data-overlay-ignore`,
  so Renshi's browser stays live; or ⌘⌥C, `COMMENT_SELECTION_KEYS`, a document listener, not a menu accelerator), then
  `QuoteCommentForm` (`CommentQuote` + `CommentField`, shared with artifact comments): a comment is required, "Add to
  message" ⌘↵, Esc / Cancel drop it. The passage is painted meanwhile with `::highlight(renshi-quote)` (`paintQuote`).
- `useTranscriptQuotes` (the chat's side): the pill goes at the end of the message, the caret after it. A click on an
  unsent one's pill (composer or queued message) edits its comment in `QuoteEditPopover` by the pill; on a sent one
  it shows the passage: the chat's `RevealContext` opens the folds and rows holding the item (`useRevealItem`), the
  scroller jumps there (`ScrollerBridge`, so it stops following the end) and the passage flashes (`findQuote`).

## Typography

A run's first chat has "Routine, today at 09:00" above its first message (features/routines' `RoutineRunLine`). A
`renshi://routine/<id>` link is its `RoutineLinkCard`, given to `MarkdownContent` by the transcript only (apps share that
component and have no routines): a card alone in its block, rows for a list of them, a chip in a sentence.

Assistant markdown is styled by the `chat-prose` utility of `@renshi/design`'s `theme.css` (no typography plugin; apps
use it too); fenced code is `MarkdownContent`'s shadcn `CodeBlock` + shiki (`use-highlighted-code`). Links in the
thread: `src/features/links/CLAUDE.md`.

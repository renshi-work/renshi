# Composer

The bottom of each `Chat` (`../Chat.tsx`): what sits above the message box, the box (`MessageEditor`,
`message-editor.ts`), the pickers, the line under it. Main's side: `src/main/chats/`.

## Above the message box

In order: `ApprovalElsewherePill`, `BackgroundStrip`, `AskCard`, then `QueueTray` inside the top of the card.
Nothing there takes the keyboard from a message being typed.

## Under the message box

`PlaceLine`: the project's avatar; before the first message, pickers: project (if many),
branch (`FolderModeMenu`), environment (`EnvironmentMenu`), a pick holding Send (`placePending`); then `project › branch ·
environment`. At its right, `BranchStatus` (`src/features/changes/CLAUDE.md`).

## Queue

- The same for every agent: the message box and the model / effort / permission pickers never lock.
  While the agent works Stop always shows, Send beside it once the box holds anything (`composer-buttons.ts`): it
  reads "Add to queue" and queues the message (`Chat.send` → `enqueue`); its attachments leave
  the draft with it, inline, and stay attached so the sweep keeps them. Each turn's end sends the next, which never takes the draft's attachments; Stop, an error or
  a reload pauses the queue (Resume).
- Rows: Send now ("Stop and send" while the agent works: the turn stops, this one goes first, the queue carries on),
  Edit in place (a small `MessageEditor`; only the attachments it had), Remove. ↑ in an empty box edits the
  last one; the tray folds to "n queued" while an `AskCard` is up.
- Pickers changed mid-turn never cut the turn (`Chat.configure`): Claude Code takes model and permission mode on the
  live process (a switch to Full access needs a new one), Copilot permission modes at once, anything else waits for
  the next message. Not done: adding a message to a running turn.

## AskCard

- The one card for everything the agent waits on, in every permission mode. It takes the focus only when the message
  box is empty, and gives it back after an answer.
- Permission: Deny `Esc` / Allow for this chat `mod+↵` / Allow once `↵` (`ask-keys.ts`): in the card, empty box or
  the chat shown, outside text fields (a focused button keeps Enter), the user's own keys only (`userKey`). In a routine's run the second
  reads "Allow for this routine" (`ofRoutine`). A routine tool's request: features/routines' `RoutineAskBody`.
- Questions (`PermissionRequest.questions`: 2–4 options, multiple choice, freeform), one at a time ("1 of 3"), the
  headers as steps: 1–9 pick (tick on multiple choice), Space picks or ticks the focused option, Enter goes on once
  something is picked, arrows move; typing a letter starts "Something else" (not when freeform is off; Esc there
  returns to the options); Skip / Esc (the agent hears it was skipped), Back, Next / Send. One single-choice question
  answers on click.
- Per agent: Claude Code's `AskUserQuestion` (`canUseTool`); Copilot's `interaction.onUserInputRequest` (one
  question); Codex, Renshi's `ask_user` on the `settings` server (so none with "No profile"). Main: `Chat.askQuestions`,
  the same pending map, waiting state and notification as a permission.

## Background work

- `BackgroundStrip`: up to two lines that only count: "3 subagents running" (the live turn's foreground subagents plus
  subagent tasks sent to the background) and "1 process running in the background" (the other tasks; it stays after
  the turn), each with a popover of names, times and Stop (background tasks: agents in `BACKGROUND_STOP`; a foreground
  subagent: agents in `SUBAGENT_STOP`).
- Tasks that outlive their call are live only (`RunnerHost.setBackground`): Claude's (Stop spares them,
  `perTaskStopAffordance`), Copilot's. A task ending between turns adds a quiet notice; if the agent then speaks by
  itself, the chat works again without a user message.

## The message box

- A TipTap doc of plain paragraphs and an inline atom `attachment { id }`. No marks; pastes are plain text (files,
  images and long texts become uploads, even with pills; mod+shift+V pastes the text). A long text goes in, then folds
  into a pill (`foldPastedText`): undo, or the same paste again, unfolds it. The placeholder shows only in an
  empty box; pills read as U+FFFC for the "/" menu; `replaceText` changes the words and keeps the pills; sending leaves
  no undo history.
- Pills sit where they were pasted, dropped (`useFileAttach` gives the drop point) or picked (the paperclip, at the
  caret); a pending one spins while main copies an upload. Things attached from outside the composer (a comment,
  recording, download, "Attach" in a tab, an artifact comment) land at the end.
- Clipboard: copy / cut / paste move pills like words (ProseMirror's own clipboard; a pill's HTML is
  `span[data-attachment]` holding its `[title]`, which other apps read). A pill the field does not take (`pastable`
  is false for a sent test-case selection or artifact ref, or another chat's pill) becomes its `[title]`; duplicates go; a pasted
  pill already in the message moves. `onCopy` holds the copied pills' items (`attachables.hold`) until the next copy,
  so a pill cut now still pastes after the next message.
- Two ways in sync: main keeps membership (`chatData.attached`), the draft keeps the order. The rules are pure and
  tested in `draft-sync.ts`: `reconcilePlan` (history-free) adds a pill at the end for an attached id without one and
  drops pills whose id left, and duplicates; `changeRequests`, the user's own edits the other way (a pill taken out
  detaches its item, ⌘Z brings it back and attaches it; an error means it is gone, and the pill goes). `Chat` applies them.
- Detaching never deletes a one-message item (upload, test-case selection, artifact ref…): `Attachables.sweepDetached`
  deletes those attached to no chat and never sent, after each message and at load, so ⌘Z can bring a pill back.
  `Attachables.markSent` marks them sent.
- Kinds answer the composer's and transcript's questions through `@/attachables`, never `a.kind ===` here: paperclip
  groups, what a pill opens (`openAction`), "Insert as text", what a ref stands for, what goes under a sent message.
  A pill's hover card is `CaptureAttachmentDetails` for every kind.

## Sending

- `chats.send(chatId, MessagePart[] | string)`. Main sends the items in part order, then the attached ones not in the
  parts, each numbered: "[Attachment 2: login.png]" in the text (a left-out upload adds "(not sent: too large)") and
  "# Attachment 2 · …" on its section.
- The transcript item keeps `text` (the words only, pills as their titles: `messageWords`) and `parts` (only when a
  pill was inline), which `UserMessage` renders as pills in the bubble; older messages show their pills above it.

## @ mentions

- `use-mentions`, `MentionMenu`, `shared/core/mentions.ts` (`mentionQuery` opens only at the start of a word). Groups:
  Artifacts (whole agent artifacts), Captures, Uploads (sent), Downloads (completed), Tests (batches), Files. A bare
  "@" lists the session's 6 newest; a query 3 per group and 8 files; a query ending in "/" lists a folder. ↑ ↓, Enter /
  Tab pick, → opens a folder, ← goes back the way it came (else up one folder), Esc closes.
- A project file or folder becomes a `FileRef` (a path, never a copy; Files tab rows drag in as the same):
  `src/features/project-files/CLAUDE.md`.

## App items

An item an app hands over (dropped from its page, Attach to chat, Start session) becomes an `AppItem` pill (kind
`app-item`, one-message like `file-ref`), never listed in a tab, the paperclip or @: the app's logo, the key in mono,
the title, "· ‹installation›" if there are several; card `AppItemAttachmentDetails`; a click opens it in its app, else
its url. Attach to chat leaves the caret after it (`focus-chat`). Drop hint:
`draggedAppObject`. The first message's item keys name the chat (`autoChatName`). Data and prompt:
`src/features/apps/CLAUDE.md`.

## Context ring

`ContextUsage` draws `ChatMeta.contextUsage` (set by the runners: `src/features/agents/CLAUDE.md`), `warning` from
80 %, `destructive` from 95 %. It reads it itself (`useContextUsage`): the meta screens get leaves it out.

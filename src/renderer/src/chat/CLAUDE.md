# Chat pane

The left side of a session (`SessionView`): its chats on the session bar's left part, then the active chat's browser
bar and every open chat's `Chat`. Main's side is `src/main/chats/` (`Chat`). Read the nested doc before changing its folder:

- `transcript/CLAUDE.md`: turns, the tool-call timeline and its fold, subagent rows, chat typography.
- `composer/CLAUDE.md`: what sits above the message box (pill, background strip, `AskCard`, queue), the message box
  and its pills, sending, @ mentions, app items, the context ring.

The message box's toolbar (`Chat.tsx`) has two groups that never trade places. Left: attach, profile (a static label
once the chat started). Right, `ml-auto` and never wrapping: the agent's mark, model, permissions, the MCP servers
(`src/features/mcp-servers/CLAUDE.md`), the context ring, the mic (`src/features/dictation/CLAUDE.md`), Stop while the agent works, Send; nothing there moves at the first message. A press on the card outside its controls
puts the caret in the box (`composer/composer-focus.ts`). Under the card, `PlaceLine` (`composer/PlaceLine.tsx`): `SessionView` builds it
once for the session; `Chat` gives its pickers the chat's state.

The toolbar is one row at any width, in CSS only: the card is a `@container`. Under `@lg` the profile, agent and
permissions are icons alone (24 px squares, named by `components/IconOnlyTooltip.tsx`) and a started chat's profile hides; under `@sm` the model's effort hides.
When the row is still too long the model's name truncates, from `@lg` after the profile's (a name with no
readable width left: the picker gets its tooltip, the static label hides). Attach, permissions, the
context ring, the mic, Stop and Send never shrink. The placeholder is one line, cut with an ellipsis (`message-field`).

## Chat pills

- Three levels, one idiom each: pills for the chats; the browsers are tabs of the workspace
  (`src/renderer/src/workspace/CLAUDE.md`), their pages small pills (only from two pages on). The browser is never in
  the chat pane: approvals and the agent's questions are the composer's `AskCard`.
- One chat has no pill (`chatBarLayout`): a `quiet` "+ New chat" instead. From two, `ChatTabs` (a `tablist`, slot
  order, no reordering), then a + ("New chat"). A pill (`ChatTab`): `ChatBadge`, `ActivityIcon` (none at rest), name
  (`max-w-48`, bold while unread); active `bg-accent`. When they do not fit they shrink, names truncating, inactive
  ones first (their × shows over the name on hover); below 420 px, or 140 px a chat, inactive pills drop the name. Only
  if even that overflows does the list scroll sideways (a mouse wheel too, `wheelToScroll`), the active one in view; +
  and Closed chats stay outside it. No tooltips (`aria-label`s only): a refused
  New chat shows its reason in a popover on it.
- Keys: ←/→ move focus (roving tabIndex, `nextPill`), ↵/Space show, ↵ on the active pill or F2 rename in place (also
  a double-click), Delete closes. Close: × on the active or hovered pill, middle-click or ⌥⌘W, at once, without
  a question; it keeps the conversation, draft and partition, and the chat comes back from Closed chats. The last open
  chat and one whose agent is running cannot close (`chatClosable`: no ×, no Close, ⌥⌘W does nothing; main refuses too).
- Empty chats never reach Closed chats: main deletes a chat nothing was said in (`chatEmpty` in `shared/chats.ts`: not
  started, nothing attached, not sending, and no draft, which the renderer passes to `chats.close`); `{ deleted }` tells
  the renderer to drop the draft, and the slot is free again.
- New chat: the bar's "New chat" or +, ⌘⇧T, the palette, Chat › New Chat (`newChat` in `SessionView`,
  `chats.create` on the starting defaults: `startingModel`, default permissions, `lastProjectProfile`), or the session's
  empty chat when it has one. It opens active with the caret in its composer; no agent ready → Settings → Agents.
  At `MAX_OPEN_CHATS` (6) the + opens a popover: "6 chats are open. Close one to start another."
- `ClosedChatsMenu` after the + (`aria-label` "Closed chats", only while some are closed): most recently closed first,
  a pick reopens and focuses it; its items are off at 6 open ("Close a chat to reopen one"). Also the palette's
  "Reopen ‹name›" and Chat › Reopen Closed Chat (the one closed last).
- No bar of its own: the browsers a chat drives are the workspace's pills on the session bar (with the chat's badge
  while several chats drive browsers). While the workspace has nothing open its launcher sits over the pane's right
  edge; in a narrow pane `launcherGap` keeps the transcript clear of it (`src/renderer/src/workspace/CLAUDE.md`).
- Every open chat's `Chat` stays mounted, `hidden` unless active, so drafts and scroll survive; it scrolls to the end
  on reveal. Not done, on purpose: `<Activity>` for hidden chats (it runs effect cleanups, and TipTap destroys the
  composer's editor then) and virtualizing finished turns. Memoizing is the answer while a chat of 500 turns / 5,000
  items, 6 chats open, types under 16 ms a key and streams without dropped frames; past that, Activity on the
  transcript only, then virtualization.
- Activating (`chats.activate`) clears unread in main and leaves the workspace showing what it showed. Keys: ⌃⇥ /
  ⌃⇧⇥ cycle (on macOS ⌘→ / ⌘← too, but in a field holding text, whose caret they move: `shared/core/caret.ts`, `hooks/use-chat-arrows.ts`), ⌘⇧T new, ⌥⌘W close; ⌘⇧P Go to Turn, ⌘⇧↑ / ⌘⇧↓ Previous / Next Turn (the turn rail,
  `transcript/CLAUDE.md`); the Chat menu lists the chats with Stop agent.
- Drafts live outside React (`drafts` in `chats.ts`, one TipTap document per chat), so opening Settings or another
  session never loses them; `moveDraft` carries one to the chat of a session made again elsewhere.
- `ApprovalElsewherePill` above the composer: another chat waits on a permission or asks a question ("project /
  chat", its icon telling which; Review activates it). The composer and everything above it follow the transcript's
  column (`px-5`, `mx-auto max-w-3xl`).

## Chat colours

`chat-1`…`chat-6` (+ `chat-foreground`) are hues away from the status tokens; `chatColor(slot)` in `chats.ts` cycles
them past 6. A `ChatBadge` wears its colour only while two or more open chats drive browsers in the session
(`chatsShareBrowsers` in `shared/chats.ts`, through `ChatColorsContext` from `SessionView`); otherwise it is neutral.

## Which chat a capture goes to

- "Add to chat" in `AnnotationDialog`, the screenshot editor and an agent artifact's comment draft, and a recording's
  Stop, are split buttons (`AddToChatButton` + `ChatTargetMenu`; the open chats from `ChatTargetsContext` in
  `chat-targets.ts`, given by `WorkspacePanel`). Wherever the targets are given the chevron ("Pick the chat") is there,
  even with one open chat ("New chat" is always a choice); only with several does the main part read "Add to chat
  ‹badge›" (`severalChats`). Without targets it is a plain button. The faint ⌘↵ inside (`ButtonShortcut`, hidden from
  screen readers) comes with `aria-keyshortcuts` on the button (`ariaShortcut` in `lib/shortcuts.ts`).
- The main part (⌘↵) goes to the chat on screen (a recording: the one on screen when it started, its badge on Stop).
  The chevron (⇧⌘↵, then the badge's digit or N) lists the open chats (the browser's driver marked "drives this
  browser") and "New chat" (⌥⌘↵; off at 6). The chat it went to, the default one too, is shown with the caret at the
  end of its composer (the targets' `show`, `Chat`'s `focusKey`), so Enter sends it.
- "New chat" saves the capture attached to no chat, then opens a chat tab as the + does with `NewChatOptions.captures`:
  main attaches it to that chat and sets its `capturedIn`, and the composer adds its pill; if no chat can open, it
  stays in Captures. `capture_added` carries `target` (`on_screen` / `other` / `new`).

Element comments, screenshots, recordings and the Captures tab: `src/features/captures/CLAUDE.md`.

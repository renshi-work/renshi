# Starting a session

Every way a session starts runs in `start.ts`: `createSessionStarter(ports)` returns a `SessionStarter`, plain TS with no
React, tested in Node by `start.test.ts` (fake ports, Vitest fake timers; one test per behaviour, read as a table). App
makes it once, gives it each render's `StarterPorts` (`SessionStarter.connect`, in an effect: every port is read when
used) and passes its functions on: the dispatcher's `newSession` (⌘N, the palette, the menu), the sidebar, the home
screen, the onboarding and `SetUpProjectDialog`, the session's place pickers, and the apps' view actions.

## Entries

- `newSession({ current, text })`: the pencil, the menu's and the palette's "New session": asks for the project
  (`NewSessionDialog`, `current` or the one on screen first), not asked with only one. No agent ready → Settings →
  Agents; no project → home. The chip on No project (`current`): there, not asked. `newSessionIn(path)`: the same, its
  project (or `NO_PROJECT`) named.
- `openDraft(place, message?)`: the **new session page**, a draft of main's (`src/main/sessions/CLAUDE.md`): the one
  on screen, else the place's unsent message, else a new one on the starting defaults (`startingModel`, default
  permissions, `lastProjectProfile`). `message` (an app's items as pills, then its words) is written in the box, or sent
  with `send`, never over words already there. Empty pages go when another opens; one with a view or a browser open
  is kept like one with words, so its browsers' sign-ins stay (`unsent.kept`).
- `moveDraft(meta, project, beforeMove)`: the page's project picker. The message follows, its @ files as their paths
  (`pillsToText`), unless one already waits there: that one opens and this one stays, with its views and browsers.
  `SessionView` asks first through `useDraftPlace` (`use-draft-place.tsx`): the open views that project does not show
  (the apps' `MoveDraftDialog`), closed once main moved it (`viewsLeave`, true from `moveDraft`); a separate copy chosen closes Files.
- `quickStart(place, message?)`: main's `sessions.quickStart`, for `editApp` only, which writes in the session's
  folder before any message.
- `startSession(request)`: the setup session: `sessions.create` with its first message, then opens it.
- `enterProject(project)`: a project added and its setup skipped: its new session page (home when no agent is ready).
- `reconfigure(meta, change)`: a draft's or a blank session's environment or folder; a blank one made again elsewhere, its draft moves to the
  new chat (`moveDraft`) and the new session opens if the old one is still on screen. A refusal goes to App's error
  dialog (`placeError`).
- `startFromApp(objects, { project, prompt, send })`: an app's `startSession`. The project the app named, else the only
  one, else asked (`askProject`: "Start session in", `likelyFirst`; the pick is remembered), then `openDraft`;
  dismissed = nothing.
- `buildApp()`: "Create app": No project's new session page (default profile, no environment), its
  message calling `build-app`; one already started there opens instead. Works before any project; a chip on a project
  goes back to All projects (`showAllProjects`), so the card shows.
- `editApp(installation, prompt?)`: "Edit with the agent": the same place and chip rule, a blank session with the prompt drafted, the app's latest
  version as a folder artifact there (`apps.edit`), renamed "Edit ‹app›", opened, then an `open-artifact` Session
  request posted to it (`commands/CLAUDE.md`). A failure is a toast.
- `attachObject(object, chat?)`: Attach to chat: into the chat given, else the one on screen (the new session page's
  too: the pill goes in its unsent message, but not while that is being sent); `'new'`, or neither,
  is `startFromApp`. In the session on screen the chat is activated; elsewhere nothing moves, and it answers the chat
  (`AttachedChat`) for the app's "Attached" toast, whose Open is `showChat(chat)`: its session opens on it.
- `retry(project, retry)`: Try again on the error screen (`NewSessionRetry`): the page or the blank start again with its
  message, or the session created again.

## The message not sent yet

`unsent.ts`: which project each draft is for, and how its Send went; the words are in `drafts` (`chat/chats.ts`).
`unsent.send` (the message box and an app's button) first stops a recording in the page's browsers, so it goes with
the message; a failed first message is given back to its box, before what was typed since, with the reason above it
(`useUnsentError`) or in a toast when the user is elsewhere. Each project keeps one message (`unsentOf`: the last failed,
else the last opened; "Draft" in the lists). `App` asks main for those that came back (`sessions.drafts()`).

## Its state

- The **starting token**: a start in flight opens its session only if nothing navigated meanwhile. App's `open` and
  `leaveSession` call `SessionStarter.cancel`. "Starting a session…" (`leaveFor` the creating state, with whether a
  separate copy is made) only shows after 150 ms, so a blank session reopened at once never flashes it.
- **Replacing**: while `reconfigure` waits, main deletes the old session first; App's `deleted` handler asks
  `SessionStarter.isReplacing` and does not go home.
- **A project wanted**: "Start session" with "Open project…" (or Clone, or a URL) in the picker waits for the project
  being added. App calls `SessionStarter.projectAdded` (true = it was waited for: the start goes on there, no "Set up"
  step) or `SessionStarter.noProjectAdded` (dismissed or failed: the start ends).

## Errors

The agent not ready (`providerUsable`) or a failed call shows the new-session screen's error with Try again: a page or
a blank start leaves the session for it (`leaveFor`), a created one sets it in place (`setNewScreen`); neither when the user
went elsewhere meanwhile.

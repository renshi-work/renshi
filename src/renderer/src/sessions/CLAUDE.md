# Starting a session

Every way a session starts runs in `start.ts`: `createSessionStarter(ports)` returns a `SessionStarter`, plain TS with no
React, tested in Node by `start.test.ts` (fake ports, Vitest fake timers; one test per behaviour, read as a table). App
makes it once, gives it each render's `StarterPorts` (`SessionStarter.connect`, in an effect: every port is read when
used) and passes its functions on: the dispatcher's `newSessionIn` (⌘N, the palette, the menu), the sidebar, the home
screen, the onboarding and `SetUpProjectDialog`, the session's place pickers, and the apps' view actions.

## Entries

- `newSessionIn(path?)`: ⌘N and every "New session": the blank session of `path` (`NO_PROJECT`: the chip is on No
  project), else of the session on screen's project (never No project), else of the most recent project. No agent
  ready → Settings → Agents; no project → home.
- `quickStart(project, message?)`: main's `sessions.quickStart` on the starting defaults (`startingModel`, default
  permissions, `lastProjectProfile`), then opens it. `message` goes in the composer's draft (`drafts`), never over a
  draft already there; a blank session holding a different draft gets a session of its own (`sessions.create`). App
  items: their pills first (`apps.attachItem`, started), then the app's words; with `send` they are sent at once
  (pills only when there are no words) and nothing is drafted.
- `startSession(request)`: the setup session and an app's start with `send` and no item: `sessions.create` with its
  first message, then opens it.
- `enterProject(project)`: a project added and its setup skipped: its blank session (home when no agent is ready).
- `reconfigure(meta, change)`: a blank session's environment or folder; made again elsewhere, its draft moves to the
  new chat (`moveDraft`) and the new session opens if the old one is still on screen. A refusal goes to App's error
  dialog (`placeError`).
- `startFromApp(objects, { project, prompt, send })`: an app's `startSession`. The project the app named, else the only
  one, else asked (`askProject`: "Start session in", `likelyFirst`; the pick is remembered); dismissed = nothing.
- `buildApp()`: "Create app": No project's blank session (default profile, no environment), its draft calling
  `build-app`, renamed "New app" while still "New session". Works before any project; a chip on a project goes back
  to All projects (`showAllProjects`), so the card shows.
- `editApp(installation, prompt?)`: "Edit with the agent": the same place and chip rule, a blank session with the prompt drafted, the app's latest
  version as a folder artifact there (`apps.edit`), renamed "Edit ‹app›", opened, then an `open-artifact` Session
  request posted to it (`commands/CLAUDE.md`). A failure is a toast.
- `attachObject(object, chat?)`: Attach to chat: into the chat given, else the one on screen; its session opens and the
  chat is activated.
- `retry(project, retry)`: Try again on the error screen (`NewSessionRetry`): a blank start again with its message, or
  the session created again.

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

The agent not ready (`providerUsable`) or a failed call shows the new-session screen's error with Try again: a blank
start leaves the session for it (`leaveFor`), a created one sets it in place (`setNewScreen`); neither when the user
went elsewhere meanwhile.

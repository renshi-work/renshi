# Views before the first message: the plan

Today a view placed in a project's sessions (an app's view, a site view) only opens in a session's workspace, and the
new session page has no workspace until the first message is sent (docs/adr/0009). So a user who wants to look at
their tickets, their mail or a site before saying anything must write first. Investigated 2026-12-28 on `rc` at
244b4550.

## Decisions (2026-12-28)

Agreed with Anouar:

- The new session page offers **the project's views**: the apps' views placed in its sessions and its site views.
- It also offers **New browser**, and **Files, read-only**, while the session would work in the project folder (no
  separate copy). Agreed in a second round the same day.
- **Every other tab still shows, disabled**, with its icon and the reason: Changes, Terminal, Run, Artifacts, Captures,
  Downloads, Uploads, Notes, Context and the tests' tabs, and Files while a separate copy is chosen. They come with the
  first message. Nothing is hidden, so the user sees what the session will have.
- A site view opens a regular session browser before the first message. The draft owns it; it stays when the message
  is sent. This amends ADR 0009 ("the workspace … now comes with the first message").
- The design is drawn by Fable on a canvas before any code (every state, every menu open):
  https://claude.ai/artifact/G87miJVExvmDnfye6W3CLi (private), 24 boards; generator in
  `~/renshi/design-sources/views-before-first-message/`.

## What the user sees

- The new session page keeps its layout: the composer, the project, branch and environment. At its right, the
  launcher card lists the whole workspace as in a session: the views, New browser and Files can be opened; the other
  rows are greyed. The reason is said once, a muted line at the card's foot: "Greyed items come with the first
  message" (agreed round 3: no tooltip, no reason repeated on each row). Files greyed while a separate copy is chosen
  adds its own line: "Files: in a separate copy, made when the message is sent". Disabled rows stay reachable by the
  keyboard and announce themselves as unavailable.
- Opening a view shows it in the workspace, beside the composer, with its pill in the session bar, as in a session.
  The + menu draws the same rows, greyed, with the same footer line. ⌘K lists what opens, and the rest as greyed rows
  under the same single line.
- Files on the page is the project folder, read-only: no edit, rename, delete or new file; its header says "Read-only
  until the first message". Choosing a separate copy while it is open closes it.
- Attach to chat in a view (and a page clip from a site view's browser) puts the item in the unsent message, as a pill.
- Sending the first message makes the session in place: the open views and browsers stay, nothing reloads, and the
  greyed rows can be opened, and Files is no longer read-only.
- The agent gets no browser it was not given: opening a site view gives nothing. Give to chat works in the draft, and
  its note reaches the first message.

## Questions (all answered, 2026-12-28)

1. **Apps that need a session** (Testing): greyed like the other disabled tabs. Agreed.
2. **Changing the project of the page**: browsers stay. A view not in the new project no longer closes silently: a
   dialog says which views are not in that project and why, and lets the user fix it there: "Add ‹view› to
   ‹project›" (places it there too, it stays open) or close it; Cancel keeps the old project. An app made for Git can
   be added to a project without Git too (as `ProjectsMenu` allows), so every row offers "Add to ‹project›", its reason
   first. Agreed; drawn in round 3 (row 8: `MoveDialog`, `MoveDialogStates`). The dialog runs before `onMoveDraft`, over
   the page's open `app:` pills, `viewInProject` for each; Add is `app.view.save` with `toggledProjects`.
3. **Send while a browser of the page downloads or records**: Send stops and saves a recording (it goes with the
   message) and waits for a running download, a row above the message box saying "Send waits for ‹browser›'s download"
   with its progress. Agreed (recommended).
4. **Leaving the page**: a page with an open view or browser is kept like one with words. Agreed.
5. **Two "New session" rows in Attach to chat**: the menu's own "New session" item is left out while the page on
   screen is itself a new session; that page is the first chat in progress. Agreed (recommended).
6. **Uploads**: stays greyed; attaching in the message box covers it before Send. Agreed.

Found while drawing: the + is in the session bar only once a pill is open (`WorkspacePills` returns nothing while
hidden with no pills), so on the page the launcher card is the way in until a view opens.

## The build

Findings with file and line are in this investigation's notes; the parts:

### Main (draft browsers)

- Browser lookups find drafts: `index.ts` `sessionBrowsers` and downloads through `sessionOrDraft`;
  `SessionManager.browserSession`, `WindowBrowsersHost.sessions`, `openOnIdentity` and the settings loop include
  `SessionDrafts.all()`.
- While a draft, `SessionDownloads` writes no `downloads.md` (it would land in the project folder); a placed hook
  after `SessionDrafts.settle` writes it, and `settle` rewrites the capture and download records' paths too
  (`RECORDS` misses `annotation.json`, `screenshot.json`, `clip.json`, `recording.json`, `download.json`).
- Send waits for running downloads and stops recordings before staging is copied (open question 3).
- Discard clears private partitions and tells the extensions, as `SessionManager.delete` and `Session.close` do.
- `move` and `reconfigure` call `syncSignIns()`.
- Tests: `drafts.test.ts` (a browser opened in a draft keeps its id through `place` and is saved; discard clears the
  partition), `manager.test.ts` (`browserSession` and the window host find a draft's browser).

### Renderer (the workspace on the draft page)

- `SessionView` mounts the same `WorkspacePanel` for a draft (so nothing remounts at Send), the handle hidden only while
  the workspace is.
- `WorkspacePanel` in draft mode: `launchItems` gets a `disabled` reason per item (a `draft` input of `pills.ts`:
  only `app`, `site-view`, `browser` and `tab:files` without a separate copy open), `launch` refuses the others; the
  launcher, the + menu and the rail draw a disabled row with no tooltip or text of its own, the reason once in a footer
  line (`launchFooter`; the rail's to screen readers only; `WorkspaceLauncher` also skips disabled rows' launch but
  keeps them in the roving focus); views of the old project's pills closed
  on a move instead of showing `RemovedView`; `"session": true` views disabled (open question 1).
- Attach to chat: the draft's chat is the chat on screen (`App.tsx`), listed by `useAttachableChats`, found by
  `attachObject` in `start.ts` (today it silently does nothing when called with no chat on the draft page).
- Files: `project-files` reads a draft's starting folder (main's `cwd`/`files` lookups through `sessionOrDraft`) and its
  tab takes a `readOnly` mode while the session is a draft; a reconfigure to a separate copy closes the pill.
- ⌘K: the palette gets the draft apart from the active session and lists its open rows, and the others greyed; `post` lets `open-view` and
  `open-site-view` through while drafting.
- `unsent.blank()` counts open views and browsers (open question 4).

### Docs

- ADR 0009 amended: views, site views, browsers and a read-only Files come before the first message; the other tabs
  show, disabled.
- `GLOSSARY.md` (Draft session), `src/main/sessions/CLAUDE.md`, `src/renderer/src/workspace/CLAUDE.md`,
  `src/features/apps/renderer/views/CLAUDE.md`, `src/features/browsers/CLAUDE.md`.

### Waves

0. Lead: the main lookups and `WorkspacePanel`'s draft mode skeleton, on `feature/views-before-first-message` from
   `rc`.
1. In parallel, each in its worktree: main's draft browsers with their tests; the workspace and pills on the draft
   page (disabled rows included); Files read-only; Attach to chat and ⌘K.
2. Lead: merge, `pnpm check`, `pnpm build` then `pnpm try` (open a Linear view, a site view, New browser and Files on the new session
   page, check the disabled rows, attach an item, send, the view and browser still there), docs, review, PR to `rc`.

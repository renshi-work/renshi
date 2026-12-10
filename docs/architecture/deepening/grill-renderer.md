# Grilling: renderer + docs candidates (3r, 5, 6, 7, 9)

Self-directed: each round's questions were answered with the recommended answer. Decisions 1-22 of
`docs/architecture/restructure-plan.md` are taken as settled. Line numbers are on `refactor/modules` at 7d95396.

## Claims checked in the code

- 3r: holds. Chat.tsx has 7 kind branches between 372 and 468: `artifact-ref` lookup (372), `app-item` / `upload` in
  `openArtifact` (429, 435, 437), the `attachedAgent` set (444), and the paperclip filter (464-468: `artifact-ref`,
  `upload-ref` and `app-item` are never offered, `test-cases` only while attached, `upload` only once sent).
  ArtifactPicker.tsx 49-50 splits uploads from the rest, and 157/167 special-case `upload` (its own icon, no kind
  label). MessageEditor.tsx 66 (pending comments of a whole `artifact-ref`) and 69 (`upload` + `source === 'text'` →
  Insert as text). TranscriptItems.tsx 47/119 (`ArtifactRefComments` under a sent message). `UploadFileIcon` in the
  picker is `UploadIcon`, the same component as upload's `pill.Icon`.
  The paperclip set does not follow from `singleUse`: `file-ref` is single-use but offered, and `test-cases` is offered
  while attached.
- 5: holds. There are 9 `setSessionRequest` calls with an `n` counter (App.tsx 630, 752, 779-830). SessionView 285-296
  copies the request into `compose` / `workspaceRequest` during render. WorkspacePanel 473-520 copies it again
  (`handledPalette`) and has its own counters (`toggleRequest`, `commitFocus`, `focusAddress`).
  The overlap between `runPaletteCommand` (755-833) and `runAppCommand` (835-917) is ~10 cases, and they behave
  differently in places:
  - the palette's stop-agent does not check that the agent is running;
  - the palette's open-in takes an `appId`;
  - the menu's browser tools are gated on `screen.kind === 'session'`;
  - the palette's print / history / bookmark go to the browser "on screen or looked at last" and show it, while the
    menu's only act on the one on screen (WorkspacePanel 351-361 vs 488-503).

  There is a third path: SessionView (269) and WorkspacePanel (403) subscribe to `system.command` themselves. App's
  setup gate does not apply to those commands.
  Current mount behaviour: a request present when SessionView mounts is dropped (`useState(request)` counts it as
  handled), so editApp's `open-artifact` after `await open()` lands or not depending on timing.
- 6: holds. App.tsx is 1188 lines with 59 imports. `newSessionIn` … `attachObject` span 325-662. `startingRef`,
  `replacingRef` and the `projectWanted` resolver are refs inside App. There are no tests.
- 7: holds. SessionManager 147-237 and 572-595 hold `BrowserViews`, `shownBrowser`, `showBrowser`, `browserOnScreen`,
  `identitiesChanged`, `clearIdentity` and `zoomFocused`, and `updateMenu` reads `shownBrowser`. session.ts 161-199
  builds `WorkspaceBrowserHost` with `manager.views` and `manager.browserOnScreen`. index.ts 505-520 wires the browsers
  handlers to manager. WorkspacePanel says "browser" 285 times (case-insensitive).
- 9: mostly holds.
  - There are 37 CLAUDE.md files totalling 264 KB, not 330 KB.
  - sessions/CLAUDE.md has 3 paragraphs over 2,000 characters. They are wrapped at ≤ 265 columns, not single lines.
  - Stale facts confirmed:
    - `Chat.releaseBrowsers` (sessions/CLAUDE.md:24, chats/CLAUDE.md:47) is now `chat.browsers.release()`.
    - "the session's first slice" (downloads/CLAUDE.md:16, agent-artifacts/CLAUDE.md:71).
    - `drafts` "in `Chat.tsx`" (sessions/CLAUDE.md:67) is now in `chat/chats.ts`.
    - `browser-views.ts` is listed under sessions (sessions/CLAUDE.md:27).
    - Five type files point at `Session.markSent`, a forwarder to `Attachables.markSent`: tests, project-files,
      uploads ×2, agent-artifacts and apps `shared/types.ts`.

## (a) Decisions

### 3r: attachable kinds in the renderer core
R1. Four new optional members on `RendererKind`: `paperclip`, `open`, `inlineText`, `refersTo`. Two new optional
    members on `PillKind`: `Preview` and `AfterMessage`. One flag: `selfDescribing`. Chat.tsx, ArtifactPicker,
    MessageEditor and TranscriptItems then contain no `kind ===` checks. Why: ADR 0002 says a kind's questions are
    answered by its entry, and these are the last ones still asked in core.
R2. `paperclip?(a, { attached }): 'Uploads' | 'Captures' | null`. Missing or null means the kind is not offered.
    Why: membership is per kind and not derivable from `singleUse` (`file-ref` and `test-cases` show this), so it has to
    be stated explicitly. It mirrors `mention?`.
    Entries:
    - upload: `a.sent ? 'Uploads' : null`
    - test-cases: `attached ? 'Captures' : null`
    - artifact-ref, upload-ref, app-item: no member
    - recording, annotation, screenshot, download, test-batch, file-ref: `'Captures'`
R3. `selfDescribing?: true` (upload). In lists the kind then shows its own `pill.Icon` and no kind label. Why: picker
    lines 157 and 167 are one fact; `UploadIcon` is already upload's `pill.Icon`.
R4. `open?(a, { sent, openExternal }): 'reveal' | 'preview' | (() => void)`. Missing means `'reveal'`.
    - app-item returns a thunk built from the feature's own `appViewActions`.
    - upload returns `'reveal'` for a sent folder, else `'preview'`.
    - `PillKind.Preview?: ComponentType<{ attachable; onClose; onInsertText? }>` is mounted by Chat on `'preview'`;
      upload's Preview is `UploadPreviewDialog`.

    Why: Chat stops importing upload and app types. `openExternal` is passed in because features cannot import
    `@/lib/clients`.
R5. `inlineText?: { has(a): boolean; read(a, sessionId): Promise<string> }` (upload: `source === 'text'`,
    `uploadsClient.text`). Why: it is used in two places (MessageEditor 69, Chat 445-459), and the feature keeps its own
    client.
R6. `refersTo?(a): string | undefined` returns the id of the whole item a reference stands for (artifact-ref without
    `file` → `artifactId`). It replaces the 372 lookup, the 444 set and the MessageEditor 66 key; the pill's pending
    count then reads `ctx.pending(refersTo(a))`.
    **Flag for the shared/main grilling:** if they add a shared "references whole X" member, this one moves there and
    the renderer reads it. The neutral name is chosen so it can.
R7. `PillKind.AfterMessage?: ComponentType<{ attachable; onOpen }>` is drawn under a sent message's bubble
    (artifact-ref: `ArtifactRefComments` when there are comments). Why: transcript lines 47 and 119 become one
    `rendererKind(a).pill.AfterMessage`.
R8. Pure helpers in `@/attachables`: `paperclipGroups(attachables, attached)`, `openAction(a, ctx)`,
    `wholeRefs(attached)`. Each is tested by a per-kind table snapshot built from `shared/attachables/test-fixtures.ts`,
    with the expected values taken from today's branches before the change. Why: decision 17 (Node, no jsdom), and the
    snapshot proves no behaviour change.
R9. The drop handlers in `useFileAttach` (`onAgentArtifactPart`, `onUploadPart`, `onProjectFile`, `onAppObject`) are
    keyed by drag type, not by kind. They stay out of scope. Why: they are a different seam (drag types), and nothing
    varies there yet.

### 5: app commands
R10. One dispatcher: `renderer/src/commands/dispatch.ts`, `dispatch(command, origin: 'menu' | 'palette', ports)`.
     `PaletteCommand` becomes `AppCommand | PaletteOnly`, where `PaletteOnly` holds only the palette's own commands
     (notifications, open-app, toggle-theme, refresh-agents, session-action, compose, open-artifact, reload-page,
     find-in-page). `new-session.project?` and `open-in.appId?` join `AppCommand` as optional fields. Why: one switch.
     Every difference between menu and palette is written next to its case and keyed on `origin`, so none is lost.
R11. Every origin difference is a row in `dispatch.test.ts`: stop-agent with an idle chat, the browser tools off the
     session screen, print/history/bookmark "on screen" vs "or last", and the setup gate. Why: no behaviour change
     must be provable in Node.
R12. The setup gate stays as it is: it applies to the commands App gates today and not to those SessionView and
     WorkspacePanel receive directly. The table names them. Why: keeping it identical; tightening it would be a
     product decision.
R13. A session channel, `renderer/src/commands/session-channel.ts`: `post(sessionId, request)` and
     `subscribe(sessionId, target, handler)`, with targets `'workspace'` and `'chat-pane'`. `SessionRequest` loses `n`.
     Why: the counter, the render-time copies and SessionView's relay all exist only to turn state into events.
R14. Delivery semantics:
     - Synchronous to a mounted subscriber.
     - Otherwise held per session and delivered once when that target subscribes.
     - Dropped when that session is left (`closeSession`).

     This deliberately differs from today in one racy case: editApp's open-artifact now always lands. That goes into
     manual-checks. Why: addressing by session id makes "a request meant for an earlier session" impossible, which is
     why today's mount-drop existed.
R15. App becomes the only subscriber to `system.command`. Session-scoped commands (show-workspace-tab, toggle-terminal,
     run, toggle-list-layout, the browser commands, new/reopen/close/cycle-chat) are posted to the active session. The
     `forwardToFind` checks (close-chat, toggle-list-layout) stay in their handlers. Why: it removes the third path;
     there is nothing to post to when no session is active, which matches today because nothing is mounted then.
R16. The `commit` and `show-browser` requests SessionView makes itself go through `post` too. The workspace's internal
     counters (`commitFocus`, `focusAddress`, `toggleRequest`) stay local. Why: they are component-internal and not
     part of this seam.
R17. Ports are an interface App implements (`navigate`, `open`, `setPalette`, `setSidebar`, clients, `post`) and
     refreshes per render through a ref. There is no screen store yet. Why: smallest change. A store is only worth it
     once a second non-React caller needs navigation.

### 6: starting a session
R18. `renderer/src/sessions/start.ts` exports `createSessionStarter(ports)`, which returns `newSessionIn`, `quickStart`,
     `enterProject`, `startSession`, `reconfigure`, `startFromApp`, `buildApp`, `editApp`, `attachObject`,
     `projectAdded(p) → consumed`, `cancel()` and `isReplacing(id)`. Plain TS with no React. Why: about 340 lines of
     orchestration across 4 clients, `drafts` and timers, testable through one interface.
R19. The starter owns the "starting token" (`startingRef`), `replacingRef` and the `projectWanted` resolver. App's
     `leaveSession` calls `starter.cancel()`, and App's `sessions.deleted` handler asks `isReplacing`. Why: these refs
     are the starter's state; App keeping them is why the logic cannot leave App.
R20. The starter's ports:
     - navigation: `show(screen)`, `open(id, chatId?)`, `activeId()`, `screenKind()`;
     - getters: `settings`, `providers`, `projects`, `sessions`, `openMeta`;
     - `pickStartProject(objects)`, which wraps `useStartSessionPicker` and `addProject`;
     - the clients, the `drafts` map, `post` (R13), `toastError`, and `setTimeout` / `clearTimeout`.

     Why: tests use fakes and Vitest fake timers, with no `window`.
R21. Tests cover:
     - the 150 ms "creating" screen only shows for a real wait;
     - a navigation in between cancels the open;
     - a blank session with a different draft gets a new session;
     - app items put their pills first and are sent or drafted;
     - the 3 startFromApp branches;
     - the agent-not-ready error leads to the retry screen;
     - reconfigure moves the draft and suppresses "go home";
     - editApp posts open-artifact to the new session id;
     - attachObject activates the chat.

     Why: these are today's invariants, unwritten.

### 7: session browsers held by core
R22. Main: `features/browsers/main/window-browsers.ts` holds `WindowBrowsers`, the browsers of every open session as
     the app window holds them. It owns `BrowserViews`, the shown browser, `show(id)`, `onScreen(b)`,
     `pageOnScreen()`, `zoomFocused(dir)`, `identitiesChanged(settings)` and `clearIdentity(id)`. Electron calls
     (`addChildView`, `webContents.getFocusedWebContents`, `clearPartition`) go behind the existing `electron.ts`
     adapter. Why: decision 8 says app-wide feature work leaves the manager.
R23. Its host is `{ sessions(): Iterable<{ id; browsers: SessionBrowsers }>; activeSessionId(); emitState;
     menuChanged(); dropHistory }`. Manager keeps `browser(id)` and `browserSession(id)` lookups and a `browsers` field.
     `updateMenu` reads `browsers.pageOnScreen()`, and index.ts wires the handlers to `browsers.*`. Why: the lookups are
     core, the behaviour is the feature's.
R24. Session's `WorkspaceBrowserHost` takes `views` and `onScreen` from `host.windowBrowsers` instead of `manager`. The
     host construction stays in session.ts (it is composition: sign-ins, downloads, captures). Why: smallest edit to a
     file the core plan also edits.
R25. Renderer: `features/browsers/renderer/use-workspace-browsers.ts` holds the strip state: shown id, collapsed
     groups, renaming, closing, find/tool/history/bookmark targets, focusAddress and pickBrowser. It returns
     `{ list, shown, show, hide, Strip, panelProps, run(request | command) }`.
     `WorkspaceBrowserStrip.tsx` holds the groups, segments, + menu and dialogs.
     WorkspacePanel keeps the fixed tabs and stays the channel subscriber; it calls `browsers.run(...)` and
     `browsers.hide()` when a fixed tab is chosen.
     Why: the feature does not depend on the core channel (decision 1), and WorkspacePanel loses about 300 lines.
R26. Pure decisions are exported and tested in Node:
     - `browserCommandEffect(command, { shown, picked, state })`;
     - `paletteBrowserEffect(request, …)`, which returns a small action list (show, expand, newTab, setFindFor…).

     Why: R11's on-screen vs looked-at-last rule lives here and must be tested.
R27. Main before renderer, serialized with the core plan's manager/session steps. Do not run 7a in parallel with any
     step editing `main/sessions/*`. If the core plan has not touched manager/session when 7a starts, 7a goes first
     and core rebases. Why: two plans editing the same 650-line class conflict line for line.

### 9: docs
R28. Docs keep seams (host interfaces, who may import what), invariants (order, never-do, UI rules such as "no
     tooltips here") and gotchas with their reason, plus links to designs. They drop inventories: component, prop, IPC
     call and file lists, and pixel sizes that are not gotchas. Why: the environment is the source of truth for
     inventories (writing-for-agents: "cache"), and inventories are what went stale.
R29. Budget:
     - root ≤ 14 KB;
     - a folder CLAUDE.md ≤ 8 KB;
     - one paragraph or bullet ≤ 800 characters.

     apps (40 KB) and browsers (22 KB) split into nested CLAUDE.md files by subfolder (apps: `main/build`,
     `main/connector`, `main/sharing`, `renderer/host`, `renderer/views`…; browsers: `main/`, `renderer/`, `history/`),
     which Claude Code loads when it reads files there. The top file of each stays a map plus its seams. Why: nested
     files load only when needed, which is progressive disclosure for free.
R30. `src/docs.test.ts` (Node, part of `pnpm test`) checks:
     - (a) size and paragraph budgets with a per-file over-budget allowlist that may only shrink (like the old barrel
       ratchet);
     - (b) every backticked token that looks like a path (contains `/` or ends in a known extension) resolves from the
       repo root, the doc's folder or `@/` = `src/renderer/src`. A bare file name must exist somewhere in `src`.
     - (c) every backticked `Class.member` whose `Class` is declared in `src` has `member` in that declaration's file.

     Why: it is cheap and quiet. It would have caught `Chat.releaseBrowsers` and the path moves, but not prose ("first
     slice") or `drafts in Chat.tsx`. Plain identifiers are not checked: too many false positives (settings keys,
     tokens).
R31. Type comments point at the owner, not a forwarder: `Attachables.markSent` / `Attachables.sweepDetached` in the 5
     `shared/types.ts`. Why: forwarders are what the core plan deletes next.

## (b) Implementation steps (each: `pnpm check`, `pnpm build`, `pnpm smoke` incl. UI walk, manual-checks entry, one commit)

**D1 (S): stale facts + type comments.** Fix the confirmed stale facts (above) and R31.
- Files: sessions, chats, downloads and agent-artifacts CLAUDE.md, plus 5 `shared/types.ts`.
- Done: grep finds none.
- Parallel with K1 and S1.

**K1 (M): renderer kind members (R1-R8).**
- Files: `renderer/src/attachables/{kind,index}.ts`, the renderer entries of uploads, tests, agent-artifacts, apps,
  captures, downloads and project-files, then Chat.tsx, ArtifactPicker, MessageEditor and TranscriptItems.
- Tests: extend `kinds.test.ts` with tables for `paperclip`, `open`, `inlineText` and `refersTo` per fixture. Write the
  expected snapshot first from today's branches.
- Done: `grep "kind [!=]== '" src/renderer/src/chat` finds only transcript item kinds, and smoke attaches through the
  paperclip.
- Touches no main code. Coordinate the names with the shared/main grilling (R6 flag).

**C1 (M): dispatcher (R10-R12).**
- Files: `renderer/src/commands/dispatch.ts` + test, `shared/core/commands.ts` (optional fields), CommandPalette types,
  App.tsx (both run* functions become `dispatch`).
- The session-scoped cases still call `setSessionRequest`, behind a port.
- Done: the origin table is green and the palette is opened and closed in smoke.
- Sequential with C2, S1 and B2 (App.tsx / WorkspacePanel).

**C2 (M): session channel (R13-R16).**
- Files: `session-channel.ts` + test (sync delivery, pending until subscribe, drop on leave, per-target), App.tsx,
  SessionView.tsx, WorkspacePanel.tsx, `lib/workspace.ts` (drop `n`). SessionView and WorkspacePanel unsubscribe from
  `system.command`.
- Done: no `n:` in renderer requests, and no `handledRequest` / `handledPalette`.
- Manual: every menu shortcut in manual-checks §5.2 behaves as before, plus editApp opens its artifact.

**S1 (M): session starter (R18-R21).**
- Files: `renderer/src/sessions/start.ts` + `start.test.ts`, App.tsx.
- Done: App.tsx loses ~340 lines, the tests in R21 are green, and smoke's blank session works.
- After C2 (it uses `post`). If C2 slips, S1 can go first with a `post` port backed by `setSessionRequest`.

**B1 (M, main): `WindowBrowsers` (R22-R24, R27).**
- Files: `features/browsers/main/window-browsers.ts` + test (fake host and fake electron adapter: show/onScreen, zoom
  focus walk, identity deleted closes orphans and drops history, clearIdentity reloads),
  `features/browsers/main/index.ts`, `main/sessions/manager.ts`, `main/sessions/session.ts`, `main/index.ts`.
- **Touches main/sessions/*: serialize with the core plan.**
- Done: manager has no `shownBrowser`, `views`, `zoomFocused` or `clearIdentity`.

**B2 (L, renderer): `useWorkspaceBrowsers` + `WorkspaceBrowserStrip` (R25-R26).**
- Files: features/browsers/renderer (new hook, strip and effects + `effects.test.ts`), WorkspacePanel.tsx.
- After C2: WorkspacePanel's channel handler forwards browser requests to `browsers.run`.
- Done: WorkspacePanel ≤ ~500 lines, the smoke browser step and manual-checks §3.12 pass.

**D2 (M): docs budget + check (R28-R30).**
- Files: `src/docs.test.ts`, the allowlist seeded with today's over-budget files.
- Parallel with any code step (it only adds a test). Write it after D1 so it starts green.

**D3 (L, can be split per doc and run in parallel per disjoint folder): trims and splits.**
- Order: apps, browsers, renderer/chat, sessions, agents, then the rest, each shrinking the allowlist.
- Each doc's subagent works only on its own folder.
- The docs of code that K1, C2, S1, B1 or B2 moved are rewritten by that step, not by D3.

Order: D1 ∥ K1 → C1 → C2 → S1 → B1 (when main/sessions is free) → B2 → D2 → D3.
K1 can also run while C1 and C2 are in progress: disjoint files except Chat.tsx, which C2 does not touch. Composer
`compose` handling moves in C2 only if it lives in Chat; check this before running the two in parallel.

## (c) Glossary / ADR proposals

- GLOSSARY: add **Reference**'s target under its existing entry, nothing new.
- GLOSSARY: add **Session request**: "Something the app asks one Session's screen to do (show a tab, a browser, put
  words in the composer); it waits for that Session's screen and is dropped when the user leaves it." Avoid: command
  (a command is the menu's or palette's; it may become a session request).
- GLOSSARY: no entry for `WindowBrowsers`; it is a code name, and the glossary is for domain words.
- ADR 0005, "Commands go through one dispatcher; session work through a session channel": hard to reverse (every
  shortcut runs through it), surprising (why not props?), and a real trade-off (props with counters vs a store field vs
  pub/sub with pending-until-subscribe). Record R14's delivery semantics there.
- No ADR for 3r (it is ADR 0002 applied) or 6 (an ordinary extraction). A one-paragraph note in ADR 0002's
  Consequences: "renderer questions core used to branch on (paperclip, open, inline text, references) are kind
  members".
- No ADR for docs. The budget and check live in the root CLAUDE.md's "Where things live" intro (one line) and in
  `docs.test.ts`.

## (d) Risks

- Behaviour drift in C1. Menu and palette differ in 5+ subtle places. Mitigation: the origin table test, written from
  today's code before the change, and manual-checks listing each shortcut and palette entry.
- C2 ordering. `post` from an async handler after `await open()` must hit the pending queue, not a stale subscriber of
  the previous session: SessionView is keyed by session id, and subscriptions are per session id. Test: post before
  subscribe, then subscribe, delivers once; leave, then subscribe, delivers nothing.
- R14 changes one racy behaviour on purpose (editApp now always reveals). Called out in manual-checks so it is not
  mistaken for a regression.
- R15 moves session shortcuts behind App's subscription. A command arriving while App's ref is from the previous render
  is the same pattern as today (`commandRef`), so no new staleness.
- B1 collides with the core plan's manager/session edits. Serialize (R27). The briefing snapshot is untouched, since
  B1 changes no prompt text.
- B2 is the largest renderer move. Native view placement depends on `browser:show` being sent from the right component
  (`BrowserPanel` mount/unmount). Keep BrowserPanel where it mounts today; move state only. The smoke browser step and
  the agent-glow manual check guard it.
- K1: `open` returning a thunk lets a feature do UI side effects from a kind entry. Keep it to navigation (apps), and
  side effects on data stay slice hooks (ADR 0002).
- D2's symbol check may flag deliberate historical names (format-1 migrations, `OC_*`). The allowlist of tokens is kept
  in the test with a reason per entry. If it grows beyond about 20, drop check (c).
- Docs trimmed too far lose the "why". The writing-for-agents rule: a gotcha or unwritten convention stays; anything
  `ls` or a type answers goes.

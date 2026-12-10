# Grilling: core main (Chat, outgoing message, kind entries, ledger, tool rows)

Self-directed: each question answered with the recommended answer, taken. Branch `refactor/modules`, after 5.2.
Decisions 1-22 of `docs/architecture/restructure-plan.md` are not re-opened.

## Verified facts (file:line)

- `chat.ts` uses SessionManager: `events.chats.{item×2,queue,background,permission,permissionResolved}`,
  `events.sessions.meta`, `notify`×2, `onScreen`, `folderPeers`, `updateKeepAwake`, `tools.urlsFor`, `tools.closeChat`×2,
  `playwright.createServer` (12-13 distinct). Session: `meta, browsers, artifacts, emitArtifacts×4, sweepDetached×3,
  markSent, beforeSend, beforeFirstSend, adoptTitle, briefingsChanged×3, save×3, touch, turnEnded` (13, not 11).
  `getSettings()` ×8. electron reaches chat.ts through `settings/store`, `sessions/store`, `telemetry`, `tracing`,
  `features/browsers/main`, `features/apps/main`; `mcp.test.ts` / `briefing.test.ts` already `vi.mock('electron')` and
  `vi.mock('../settings/store')`.
- `deliver` 704-776: ledger (716, 726-728), naming (730-732), telemetry (736-737), restarts (741-751), prompt (757-770),
  notes (785-815). Confirmed.
- Kind branches in main/shared: chat.ts:725, 732, 763; session.ts:604-605, 616, 656; shared/chats.ts:167 (`sessionMovable`);
  store.ts:154/156 (format-1 migration, left alone). `SharedKind.problems` is NOT "withheld": a download that was
  interrupted counts as a problem and is still sent, so 725/763 need their own member.
- `Session.addArtifact` (602) has no caller in src/main or src/features: dead. `adoptCaptures` (612) is generic (agent
  artifacts' chips use it too: `session-artifacts.ts:96`).
- Five feature ledgers: `DownloadsLedger`, `CapturesLedger`, `UploadsLedger`, `ArtifactRefLedger`, `ProjectFilesLedger`;
  `folder: … kindDir(this.filesDir, …)` 7×; constructor 126-287; chain `ipc/attachables.ts:17-21` → `manager.ts:606-638`
  → `session.ts:622-665` → `session.attachables`.
- `RunnerHost` = 24 members (`features/agents/main/runner.ts`). Tool results travel as partial upserts with `name: ''`,
  `input: undefined` (claude.ts:425-434, 466; copilot.ts 370-374, 457-468) and Chat.upsert (433-459) guesses by
  `kind==='tool' && background && !name`. App-server prefix stripping is done 3 ways: claude `APP_TOOL` regex,
  codex.ts:172, copilot.ts:104. Renderer `transcript.ts:15-33` maps the runners' names (`Shell`, `Edit files`,
  `Web search`) plus Claude's to a ToolKind; `SUBAGENT_TOOLS` too.

## Design tree, round by round

### Round 1 (roots)
- Q1 Order of the five candidates? -> Kind members first, then outgoing message and ledger (parallel), then ChatHost,
  then RunnerHost tool results. Why: each later step consumes the earlier members; ChatHost is easiest once `deliver`
  is small and the ledger is one object.
- Q2 Is Chat's seam a real one? -> Yes: two adapters (Session+Manager in prod, a fake in `chat.test.ts`); plus the
  Runner port gets its second adapter (fake runner). Why: queue / Send now / Stop / approvals / restarts span the runner
  and the host; only a host + runner-factory seam lets a test drive them.
- Q3 Settings through the host? -> No: `getSettings` stays a module read, mocked in tests (`vi.mock('../settings/store')`).
  Why: `chatBriefing`, `agentEnv`, `chatProfile`, `sessionVariables` all read it; injecting it into Chat only gives two
  sources of truth. Local-substitutable dependency; precedent in two tests.
- Q4 electron in Chat tests? -> `vi.mock('electron')` + `vi.mock('../telemetry')` in `chat.test.ts`, like mcp.test.
  Why: the electron imports are transitive through feature entries (browsers, apps) that Chat legitimately builds.

### Round 2 (after Q1-Q4)
- Q5 ChatHost shape? -> Five grouped fields, no flat bag: `session` (meta getter, save, touch, metaChanged, adoptTitle,
  beforeFirstSend, beforeSend(list), turnEnded, briefingsChanged, folderPeers), `ledger` (= `Pick<Attachables,'find'|
  'markSent'|'changed'|'sweepDetached'>`, the real ledger object itself), `app` (notify(kind,text), onScreen(),
  activityChanged()), `agent` (createRunner(provider, RunnerHost), mcpUrls(), closeTools(), browsers(): SessionBrowsers,
  browserServer(target, secrets)), `emit` (the `chats` contract emitter). `saveChat` moves behind `session.saveChat`.
  Why: groups mirror the dependency categories; a fake is one `fakeChatHost()` with spies; the ledger needs no wrapper.
- Q6 Where does the real adapter live? -> `src/main/sessions/chat-host.ts` (`chatHost(session, manager): ChatHost`),
  built where Session constructs a Chat. Why: Session already knows manager; Chat stops importing Session/SessionManager.
- Q7 Restart rule as its own pure module? -> No. A private `needsNewProcess()` in Chat, tested through Chat with the
  fake runner (count of `createRunner`). Why: three booleans is a shallow module; ordering with Stop / setup script is
  the behaviour worth testing, and it only shows through Chat. Keep `briefingChanged()` called only for system-prompt
  agents (its side effect clears a stale mark); one `restartAgent()` instead of up to three (idempotent today).
- Q8 Outgoing message as a pure module? -> Yes: `src/main/chats/outgoing.ts`, `outgoingMessage({ parts, attachables,
  tools, notes }) -> { written, prompt, images, sent }`, using the main kinds registry; plus pure
  `variablesSetNote(before, now)` and `folderNote(before, now)`; Chat keeps the memory (`variableValues`, `folderSeen`).
  Why: it is exactly what the agent reads (like the briefing) and deserves a snapshot over the shared FIXTURES.
- Q9 What stays in `deliver`? -> Order of side effects, unchanged: stopRequested reset, ids, empty check, draft cleared,
  `beforeSend`, user item, `markSent`, `changed` (only when ids), `sweepDetached`, title/name, freeze, turn start,
  skill telemetry, running, setup wait, restart, Stop check, runner, outgoing message, trace, send. Why: the order is
  load-bearing (sweep must see the user item; chips filled before the transcript keeps them).

### Round 3 (kind entries, ADR 0002)
- Q10 chat.ts:725/763 upload problem? -> New `SharedKind.withheld?(a): string | undefined` = why it does not go out
  ("too large"); upload: `UPLOAD_PROBLEMS[a.problem]`. Outgoing message filters on it and writes " (not sent: …)".
  Why: `problems` means "things went wrong in it", not "not sent" (interrupted downloads are sent).
- Q11 chat.ts:732 app-item keys? -> `SharedKind.key?(a): string | undefined` (its short handle a chat may be named after).
  Why: `autoChatName({ keys })` is generic; only apps know their key.
- Q12 session.ts:604/616 test-batch? -> Delete dead `addArtifact`; `adoptCaptures` uses `SharedKind.recordsChat: boolean`
  (sets `capturedIn` when true; test-batch false, its chat is `startedBy`, set by the tests slice). Why: adopt is generic.
- Q13 session.ts:656 `takeAppItems`? -> Ledger view gains `attachedTo(chatId): A[]`; `SessionAppItems.take(chatId,
  from.apps.attachedTo(fromChat))`. Why: the slice filters by its own kinds; core stops naming `app-item`.
- Q14 shared/chats.ts:167 `sessionMovable`? -> `SharedKind.movesWithSession: boolean` (app-item true). Why: shared core
  is read by both processes; it must not name a feature's kind.
- Q15 store.ts:154/156? -> Leave: one-time format-1 migration, frozen code. Why: no behaviour change and never extended.
- Q16 Renderer branches (for the other grilling, same member names where shared): `ArtifactPicker.tsx:49-50,157,167`
  (group/label: `RendererKind.pickerGroup`), `Chat.tsx:464-468` (what the paperclip lists: `SharedKind.listed?(a,
  attached)` or renderer `inPicker`), `Chat.tsx:429-437` (pill click: existing `reveal`), `MessageEditor.tsx:66,69`
  (pill actions: `RendererKind.pillActions`), `TranscriptItems.tsx:47,119` + `Chat.tsx:372,444` (artifact-ref comment
  chips: agent-artifacts' own renderer, `RendererKind.messageFooter`), `Chat.tsx` struck-through upload pill =
  `withheld`. Main/shared need only Q10-Q14.

### Round 4 (ledger)
- Q17 One view type? -> `AttachablesView<A>` = list, add, changed, find (kept), require (kept or a sent copy; throws "That
  artifact was deleted." once its folder is gone: today's `Session.findArtifact`), wasSent, attachedTo(chatId) (ids:
  `attached`), delete, replace, folder(kind: A['kind'], id, createdAt). Lives in the leaf `src/main/attachables/kind.ts`
  (features may import it). Why: removes the per-slice spreads and the 7 `kindDir` lambdas; ledger host gains
  `filesDir()`.
- Q18 Feature `*Ledger` types? -> Become `Pick<AttachablesView<X>, …>` aliases in each feature (each keeps the narrow
  subset it uses; its test fakes unchanged). Why: decision 1 (a feature names what it needs), one source of meaning.
- Q19 Forwarder chain? -> `attachablesHandlers` gets resolvers `ledgerOfChat(chatId)` / `ledgerOf(sessionId)` and
  `releaseClipboards()`; `Attachables.attach` calls `changed` itself when it changed something; delete manager's
  `attachArtifact/holdArtifacts/deleteArtifact/findArtifact/revealArtifact/artifactImage` and Session's
  `attachArtifact/deleteArtifact/findArtifact`; `index.ts:585` uses `session.attachables.require`. Why: decision 8.
  Session's `markSent/sweepDetached/emitArtifacts/beforeSend` stay until step E so steps B and D touch disjoint files.
- Q20 Split Session's constructor into host files? -> No, only what Q17 removes. Why: moving lines is not depth.

### Round 5 (tool rows)
- Q21 Partial upserts? -> `RunnerHost` gets `toolEnded(id, { status, output, parent? })` and `toolInBackground(id)`;
  `upsert` only for whole items. Chat's merge becomes two explicit methods (keep: unknown id pushes a nameless row;
  `stopped` rule unchanged). Why: the convention (`name: ''`) is hidden knowledge shared by 3 runners and Chat.
- Q22 Regroup RunnerHost's 24 members? -> No; +2 members, and `reportCommands` goes if `fromReported` (pure shape
  conversion, chats/commands.ts:184) moves to `features/agents/main` (claude calls it, then `setCommands`). Why: every
  member is a distinct fact a runner needs; grouping changes 3 runners for no depth.
- Q23 App-server name stripping? -> `features/agents/main/tool-rows.ts`: `mcpRowName(server, tool)` (codex, copilot)
  and `appToolRowName(fullName)` (claude). Copilot's permission-prompt name stays as is (behaviour). Copilot's two
  completion mappings share `endedRow(data)`. Why: one rule, one test across the three spellings.
- Q24 Renderer's tool vocabulary? -> `TOOL_KINDS`, `toolKind`, `SUBAGENT_TOOLS` move to `features/agents/shared/tool-kinds.ts`
  (renderer transcript imports them); the runners' mapped names become constants there; a test asserts each mapped
  name (Copilot `TOOL_NAMES` values, Codex `Shell` / `Edit files` / `Web search`) has a kind. No persisted field.
  Why: a `toolKind` on `AgentItem` would still need the table for old transcripts.

## (a) Decisions

- C1 Order: kinds -> outgoing message ∥ ledger -> ChatHost -> runner tool results; tool vocabulary in parallel early. Each consumes the previous.
- C2 Chat reaches its session and the app only through `ChatHost` (5 groups: session, ledger, app, agent, emit). Two adapters: prod and test fake.
- C3 The runner factory is on `ChatHost.agent.createRunner`. Gives the Runner port its second adapter (fake runner).
- C4 Settings stay a module read, mocked in tests. One source of truth for Chat and the briefing it builds.
- C5 Chat tests mock electron and telemetry like mcp.test. Transitive imports through legitimate feature entries.
- C6 Real adapter in `main/sessions/chat-host.ts`; Chat imports neither Session nor SessionManager. Session already owns both.
- C7 No restart module: private `needsNewProcess()`, one `restartAgent()`, tested through Chat. Three booleans are shallow; ordering is the behaviour.
- C8 `main/chats/outgoing.ts`: pure outgoing message + the two catch-up notes, snapshot-tested on FIXTURES. It is what the agent reads.
- C9 `deliver` keeps today's side-effect order verbatim. Sweep and chips depend on it.
- C10 `SharedKind.withheld?(a)` for attachments not sent (uploads). `problems` means something else.
- C11 `SharedKind.key?(a)` for naming a chat after its items. Only apps know keys.
- C12 Delete dead `Session.addArtifact`; `adoptCaptures` uses `SharedKind.recordsChat`. Adopt is generic.
- C13 `takeAppItems` via ledger view `attachedTo`. Slice filters its own kinds.
- C14 `SharedKind.movesWithSession` for `sessionMovable`. Shared core must not name a kind.
- C15 Format-1 migration branches stay. Frozen, never extended.
- C16 Renderer kind members named for the other plan (pickerGroup, listed, pillActions, messageFooter; withheld reused). Same words across plans.
- C17 One `AttachablesView<A>` (incl. require, replace, attachedTo, delete, wasSent, folder) in the main kinds leaf. Removes spreads and 7 lambdas.
- C18 Feature `*Ledger` types become `Pick<AttachablesView<X>, …>`. Narrow needs, one meaning.
- C19 attachables IPC talks to the ledger through resolvers; manager/session forwarders deleted. Decision 8.
- C20 Session constructor not split into files. Moving lines is not depth.
- C21 `RunnerHost.toolEnded` / `toolInBackground` replace partial upserts. Removes a hidden convention.
- C22 RunnerHost stays flat; `reportCommands` folds into `setCommands` if `fromReported` moves to agents. Fewer members, no churn.
- C23 `tool-rows.ts` naming helpers; Copilot's duplicate completion mapping shared. One rule.
- C24 Tool vocabulary (`toolKind`) in `features/agents/shared`, with a coverage test. Runners and renderer share one table.

## (b) Implementation steps

Every step: no behaviour change; `pnpm check` + `pnpm build`; briefing, tool-list (`mcp.test`), kinds snapshots unchanged
(`vitest` without `-u`); update the folder `CLAUDE.md`s; one commit.

1. **A. Kind members** (M). `shared/attachables/kind.ts` (+`withheld`, `key`, `recordsChat`, `movesWithSession`),
   `shared/attachables/index.ts` helpers, the kinds of uploads/apps/captures/tests/downloads/agent-artifacts/project-files
   `shared/kind.ts`, `shared/chats.ts:167`, `session.ts` (delete `addArtifact`, `adoptCaptures`), `chat.ts:725,732,763`.
   Tests: `shared/attachables/kinds.test.ts` table of the four members per fixture; `sessionMovable` cases.
   Done: no `kind ===` in chat.ts / session.ts / shared/chats.ts except `takeAppItems` (D). Parallel with C1.
2. **C1. Tool vocabulary and row names** (S). `features/agents/shared/tool-kinds.ts` (+index), `agents/main/tool-rows.ts`,
   `claude.ts`, `codex.ts`, `copilot.ts` (`endedRow`), `renderer/src/chat/transcript/transcript.ts`. Tests: tool-rows
   (same row name from the three spellings, app server bare, others `mcp__s__t`), mapped-names coverage. Parallel with A.
3. **B. Outgoing message** (M). New `main/chats/outgoing.ts` + `outgoing.test.ts`; `chat.ts` `deliver`,
   `variablesSetNote`, `folderNote` call it. Extract verbatim, then snapshot: every fixture, labels, withheld upload,
   >MESSAGE_IMAGES_MAX images (temp files), notes order, attachments-only message, NO_TOOLS. After A. Parallel with D
   (B: chat.ts + chats/outgoing*; D never edits chat.ts).
4. **D. Ledger view and IPC** (L). `main/sessions/attachables.ts` (+filesDir host, attach emits, view members),
   `main/attachables/kind.ts` (`AttachablesView`), `session.ts` constructor wiring, `takeAppItems`, the five feature
   slices' ledger types and `folder` call sites (downloads switches to `(kind,id,createdAt)`), `ipc/attachables.ts`,
   `manager.ts` (forwarders out), `main/index.ts:585`. Tests: `attachables.test.ts` for require / replace / attachedTo /
   folder / attach-emits; `ipc/attachables.test.ts` through resolvers; features' tests unchanged except types. After A.
5. **E. ChatHost** (L). New `main/chats/host.ts` (interface), `main/sessions/chat-host.ts` (adapter), `chat.ts`,
   `session.ts` (Chat construction; drop `markSent/sweepDetached/emitArtifacts` forwarders Chat used), `manager.ts`
   (`updateKeepAwake` etc. stay, called by the adapter), new `main/chats/test-host.ts` (`fakeChatHost`, `fakeRunner`) +
   `chat.test.ts`: message while running is queued and goes at turn end; Send now stops then sends that one first and
   the queue carries on; Stop pauses the queue, an error too, Resume sends; approval event, answer, abort -> deny, turn
   end denies all; configure mid-turn -> new runner at next message; stale briefing (system-prompt) -> new runner,
   Codex not; variables changed -> new runner + "Set since your last message"; Stop during setup -> turn ends unsent;
   running tools marked stopped; unread off screen; finish notification; `forgetArtifact` drops queued pills.
   Done: chat.ts imports no `sessions/session`, `sessions/manager`, `sessions/store`. After B and D.
6. **C2. Tool results** (M). `agents/main/runner.ts` (+`toolEnded`, `toolInBackground`, -`reportCommands` if
   `fromReported` moves), `claude.ts`, `codex.ts` (none: whole items), `copilot.ts`, `chats/commands.ts`, `chat.ts`.
   Tests: E's `chat.test.ts` cases for merge (result keeps name/input, background flag only, stop-cut, unknown id) stay
   green before and after; copilot.test fake host updated. After E (E's tests guard the merge first).

Parallel: {A, C1} then {B, D} then E then C2.

## (c) Glossary / ADR proposals

- **Turn**: one exchange in a **Chat**, from a message the agent gets to the moment it stops working. _Avoid_: run.
- **Queued message**: a message the user sent while the agent worked; it goes out when the **Turn** ends, unless paused.
- **Outgoing message**: what the agent receives for one user message: **Catch-up notes**, the user's words with each
  **Attachment** marked in place, then each **Attachment**'s section.
- **Catch-up note**: a line before the user's words telling the agent what changed since its last message (variables
  set, browsers given or taken, the project folder's branch or the sessions working there).
- **Withheld attachment**: an **Attachment** that does not reach the agent (a file too large to copy); the message says so.
- ADR 0005 (optional, offered): "A chat reaches its session and the app through one host; settings stay a module read"
  (surprising: settings not injected; trade-off taken in C4).
- Restructure plan decision 4: add `withheld`, `key`, `recordsChat`, `movesWithSession` to the shared kind list; decision 5:
  the view members of C17.

## (d) Risks

- `deliver` order (beforeSend -> user item -> markSent -> changed -> sweep): a reordered extraction drops chips or sweeps
  a sent upload. Mitigation: B moves code verbatim; E tests a sent upload survives the sweep.
- `briefingChanged()` has a side effect (clears an unchanged stale mark): calling it for Codex or skipping it for Claude
  changes restarts. Mitigation: C7 keeps the call site condition; test both agents.
- Event order (queue event before attachables event in `enqueue`; `permissionResolved` before waiting=false): fakes record
  the emitted sequence and tests assert it.
- Throttled item events (60 ms timers): Chat tests use `vi.useFakeTimers()`; `dispose` clears them.
- `vi.mock` lists drift as Chat's imports change: a new transitive electron import fails chat.test loudly (good) but needs
  a mock line; keep mocks at the top with a comment naming why.
- ChatHost too wide (≈20 members): grouped; any new member must name its group; review in E.
- `withheld` vs renderer struck-through pill must agree; the renderer plan reuses the member (C16).
- Copilot's completion for an unknown call id must still push a nameless row (C21 keeps it); tool-rows names must stay
  byte-identical for saved transcripts (C23 test).
- `require` vs `find` confusion in slices (kept-only vs sent copies): JSDoc on the view and the Pick types.

# Deepening plan (after the restructure)

The restructure (`restructure-plan.md`) gave every feature a host interface and Node tests. This plan does the same for
the core every message goes through, and removes the last places where core still knows feature details. Source: the
architecture review of 2026-12-05 (candidates 1–9) and two grillings that took every recommended answer:
`deepening/grill-core.md` (decisions C1–C24) and `deepening/grill-renderer.md` (R1–R31). Those files hold the full
reasoning; this one is the direction and the checklist, which is the progress record.

## Direction

- **Chat is tested on its own.** `Chat` reaches its session and the app only through `ChatHost` (session, ledger, app,
  agent, emit); the session builds the real adapter, tests a fake host and a fake runner. Settings stay a module read.
- **The Outgoing message is pure.** What the agent receives (Catch-up notes, words with Attachments marked, sections,
  images) is built by `main/chats/outgoing.ts` and snapshot-tested like the briefing. `deliver` keeps its side-effect
  order verbatim.
- **Kinds answer their own questions.** Core stops branching on `kind ===`: shared members `withheld`, `key`,
  `recordsChat`, `movesWithSession`; renderer members `paperclip`, `selfDescribing`, `open`, `inlineText`, `refersTo`,
  `pill.Preview`, `pill.AfterMessage` (ADR 0002 finished). The renderer reads the shared `withheld` for the struck-through
  pill; `refersTo` stays renderer-only.
- **One ledger view.** `AttachablesView<A>` (list, add, changed, require, replace, attachedTo, delete, wasSent, folder);
  the five feature ledger types become `Pick`s of it; the IPC handlers reach `session.attachables` directly, the manager
  and Session forwarders go (decision 8 applied to core).
- **One tool vocabulary.** Tool kinds live in `features/agents/shared`; one helper names transcript rows for all three
  agents; `RunnerHost.toolEnded` / `toolInBackground` replace the partial-upsert convention.
- **One command path.** `dispatch(command, origin)` replaces the two switches; Session requests go on a session channel
  (ADR 0005). Session start flows leave `App.tsx` for `renderer/src/sessions/start.ts`.
- **Browsers finish moving.** `WindowBrowsers` (features/browsers/main) takes views, the shown browser, zoom and
  identities from SessionManager; the workspace browser strip and its state move into features/browsers/renderer.
- **Docs are seams, not inventories.** Root ≤ 14 KB, a folder CLAUDE.md ≤ 8 KB, a paragraph ≤ 800 characters; apps and
  browsers split into nested CLAUDE.md files; `src/docs.test.ts` checks budgets (shrink-only allowlist), backticked
  paths and `Class.member` symbols.

## Rules for every step

No behaviour change except ADR 0005's one racy case. `pnpm check`, `pnpm build`, `pnpm smoke` (calls + UI walk) pass;
briefing, tool-list and kind snapshots unchanged (vitest without `-u`); the folder CLAUDE.md files follow the code; a
`manual-checks.md` section with unticked boxes; one reader-facing commit per step. Steps run in parallel only on
disjoint files, each in its own worktree branch off `refactor/modules`, merged back when green.

## Steps

Phase 1 (parallel)
- [x] A · Kind members in main/shared (C10–C15)
- [x] TV · Tool vocabulary and row names (C23–C24)
- [x] D1 · Stale doc facts and type comments (R31)
- [x] CD · Command dispatcher (R10–R12)

Phase 2
- [x] CS · Session channel (R13–R16) — after CD
- [x] B · Outgoing message (C8–C9) — after A
- [x] L · Ledger view and attachables IPC (C17–C20) — after A, parallel with B
- [x] K1 · Renderer kind members (R1–R9) — after A

Phase 3
- [x] S1 · Session starter (R18–R21) — after CS
- [x] E · ChatHost, fake host and runner, `chat.test.ts` (C2–C7) — after B and L
- [x] TR · Runner tool results (C21–C22) — after E
- [x] B1 · `WindowBrowsers` in main (R22–R24, R27) — after E (main/sessions free)
- [x] B2 · Workspace browser strip in the feature (R25–R26) — after CS and B1

Phase 4
- [x] D2 · Docs budget and check (R28–R30)
- [x] D3 · Trims and splits, one agent per folder (R29)

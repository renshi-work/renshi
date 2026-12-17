# Routines

Messages Renshi sends by itself at their times, each in a new session (GLOSSARY.md: **Routine**, **Run**). Why it works
this way: `docs/adr/0011-routines-run-on-this-computer.md`; every decision: `docs/architecture/routines-plan.md`.

## Behaviour

- Made by asking for it in any chat: the built-in skill `create-routine`, then one approval card. The screen lists,
  edits by hand, runs, pauses and deletes; its + opens New session with the skill in the box. No button in the composer.
- `Routine.tell`: `always` (a banner, the session stays in the list), `finds` (nothing to report: settled, no banner),
  `stuck` (settled unless it waits or fails). A wait and a failure always tell, but a start by hand that fails, whose
  error the user sees at once.
- `Routine.missed`: a time found more than 2 minutes late gives one run (`run`) or a missed line (`skip`). A time that
  comes while the run before it goes or waits is missed too (`busy`), one line however many.
- A run ends with its session's first turn; a turn its agent then begins by itself (background work that ended) is still
  the run's, and its words replace the result. From the user's first message there (`RunOutcome.followed`) it is an
  ordinary session, but for the allowances, which last as long as the routine. The next run settles the earlier ones
  that are read and at rest.
- Deleting a routine keeps its sessions; removing a project deletes its routines.

## Main

- `main/center.ts` (`createRoutineCenter(host)`): the list, the clock, the runs. It reaches sessions, Electron and the
  time only through `RoutineCenterHost` (`main/host.ts`), which core gives it (`src/main/routines-host.ts`), and answers
  core's sessions through `RunSessions`. `center.test.ts` drives it with a fake clock.
- The clock: a timer to the next time, 30 s at most (it does not count sleep), and a look at each wake-up. The next
  time is never stored: `since` is the moment up to which a routine's times are dealt with, `nextTime` and `lastMissed`
  (`shared/schedule.ts`, local time, both changes of hour tested) say the rest.
- Sessions are made one after the other (git makes one worktree at a time). A run whose agent is at rest at two looks
  30 s apart is over even when nobody said so, or it would hold back every later run.
- `main/routines-file.ts`: `<userData>/routines.json`, checked entry by entry when read (a broken routine is left out,
  the others stay), the last 100 runs of each kept.
- `main/launch-note.ts`: what a run's agent is told with its message, once, as a Catch-up note (`Session.sliceNotes`):
  nobody typed it, why it is late, the last run's result (fenced), how to end. `main/result-line.ts` reads the result
  back: the first line of the last message; "Nothing to report" at its start is quiet.
- `main/allowances.ts`: what "Allow for this routine" keeps. The exact command, the site, the file, edits inside the
  session's folder, a connector's tool; when in doubt none (the button is not offered), and never an agent's own
  configuration. The agent hears "once" each time (`Chat.requestPermission`): its own "always" is wider. Any change
  here needs a test that the next wider thing still asks.

## The agent's tools

`main/tools.ts` (`registerRoutineTools`, the `settings` server; words in `tool-words.ts`, times in `tool-schedule.ts`):
`list_routines`, `read_routine`, `create_routine`, `change_routine`, `pause_routine`, `run_routine`, `delete_routine`.

- Create, change and delete ask with a `RoutineAsk` (`RoutineAskBody` draws it), not in Full access. The draft is
  checked before the question, so the user never approves one that is refused.
- In a routine's own run only the first two and pausing work (`RoutineCenter.running`): no routine makes others.
- Full access is refused unless the chat has it; the user gives it on the page. The card of a change to a routine that
  has it says so when the chat has not.
- Answers carry `renshi://routine/<id>` links (`routineLink`), drawn in the transcript as `RoutineLinkCard`, live.

## Renderer

- `Routines` (the screen) over `useRoutines`, a `createStore` store kept live by the contract's `changed` event. Every
  control saves at once; the message is a draft until Save, kept by `renderer/place.ts` with the routine opened last.
  Beside the list the open routine is always the selected one: the list's order changes while it is edited.
- Pure parts, tested: `status.ts` (the list's groups and lines), `run-words.ts`, `schedule-form.ts` (the When control's
  fields from a schedule and back), `allowance-words.ts`, `link-status.ts`, `ask-change.ts`.
- In core: `RoutinesBarButton` (the sidebar), `RoutineRunLine` (above a run's first message), `RoutineAskBody` (the
  approval card), `RoutineLinkCard`. What they ask of the app: `configureRoutines`.

## Outside this folder

`SessionMeta.routine` and the first parameters of a run (`SessionManager.create`), the window kept, the tray and the
login item (`src/main/shell/CLAUDE.md`), the settings `keepRunning` and `openAtLogin`, the skill's text
(`src/features/skills/shared/builtin-skills.ts`), the alarm clock on a session's card.

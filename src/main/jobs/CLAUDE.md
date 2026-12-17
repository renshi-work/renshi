# Jobs

The commands Renshi runs for a session: `SessionJobs` (`session-jobs.ts`), one per `Session` (`session.jobs`), a
session slice. Today the tests run through it (`nodePlaywright`, `src/features/tests/CLAUDE.md`), and apps' `session.run`
(`src/features/apps/main/server/CLAUDE.md`). Its shapes are the app SDK's
(`SessionCommand`, `SessionJob`, `JobEnd`: `packages/app-sdk/src/session.ts`), types only. Terminals and setup scripts
are not jobs.

## A job

- `start(command, by)` runs a program, never a shell line: on the user's PATH, or a path relative to its folder
  (Windows' shims: `programSpawn`). It runs in the session's folder, or a `cwd` inside it (links resolved), with the
  variables of the session's environment or of the one `command.environment` names by id (`agentEnv`: global < project
  < environment < Renshi's own), then `command.env`.
- It rejects with nothing left running when the program is not found or does not start, the key is taken, the folder or
  environment is not there, the user declined (`JobDenied`) or the session is closed.
- Output goes straight to the file `log` (no pipe): complete when the job ends, written even while Renshi is busy.
  `log` is an absolute path the caller has checked; without one the output is dropped.
- `key`: one running job of a key per session. The key is free again when the job has ended.
- `stop()`: SIGINT to the process group, as Ctrl-C; SIGKILL to what is left 5 s later. `done` then waits for the
  whole group, not only its leader. On Windows the process tree ends at once.
- Deleting the session or quitting stops every job (`dispose`); `killGroupLater` still ends, once Renshi is gone, one that ignores
  the signal. `SessionManager.delete` waits for `ended()` before it removes the folder. A `detached` job (a viewer the
  user closes) is left out of both.
- `variables(environment?)` gives names and whether each is set. Never let a value out of here, an error text included.

## Who may start one

- `by` is `'allowed'` (the user pressed the button, or this very run was already asked about) or, for a call made by an
  agent, how to ask: `(ask) => chat.approveJob(toolName, ask, signal)`. Only `true` starts anything.
- `Chat.approveJob`, on the session's environment: the rule and the Allow of `Chat.approveProjectCode` (asked after an
  agent changed files in the folder).
- On another environment: a card that names it ("Run 3 tests on Production"), in every mode but Full access, whatever
  changed. "Allow for this chat" holds for that environment only, until Renshi quits; in Ask first and Auto-accept
  edits it asks again once another chat's agent changed files.
- The environment asked about is the one it runs on, whatever the user switches the session to meanwhile.
- The card's words come from `PermissionRequest.job`, which only main sets (`permissionDetail`).

## Marks

`session.marks` (`FolderMarks`, `src/main/platform/folder-marks.ts`): `mark()` is the folder as it is now, `changedSince(mark)` the
files that differ with their lines. Marks live in the session's data folder and go with it.

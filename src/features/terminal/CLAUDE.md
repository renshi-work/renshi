# Terminal

The Terminal pill of the session workspace: shells in the session's folder, and Run (the project's run command,
`ProjectSettings.runScript`) in a new one.

## Behaviour

- `useSessionTerminals(sessionId)` holds a session's shells (listed on mount, exits followed, `create`, `close`).
  Core's `WorkspacePanel` calls it, owns the Terminal pill (`terminal`, one for all the shells), ⌘J and the `run`
  command, and mounts `TerminalPanel` while the pill shows and there is a shell (an exited one counts until closed).
- `TerminalPanel`: the pill's whole height, a row of one tab per shell (core's `SubTabRow` and `SubTab`, as a browser's
  pages; Delete on a tab closes it), + for a new one, Run when the project has a run command (Stop while its shell is
  alive), the shell picked under it.
- What runs in a shell (`TerminalInfo.running`) is in its tab's accessible name. × on a shell's
  tab, or on the pill (every shell), closes at once while nothing runs, else asks (`CloseTerminalDialog`, naming
  what runs: closing stops it; `requestClose` / `closing` of `useSessionTerminals`). Stop does not ask.
- ⌘J, Run (its shortcut and menu item) and Terminal in the launcher or the + menu open the pill (and the workspace),
  starting a shell when there is none; ⌘J with the Terminal on screen goes back to the pill shown before it (none: hides
  the workspace, not as the user), its shells still running. The last shell closed closes the pill. Shells found when
  a session is shown give it its pill, not shown (`workspace/CLAUDE.md`).
- `TerminalView`: one shell drawn with xterm.js (design-token colours, following light / dark); on mount it writes the
  output kept so far, then follows the `data` events; keys go out with `write`, its size with `resize`.
- Main (`TerminalManager`): each shell is the user's interactive shell (a login shell on macOS and Linux, PowerShell on
  Windows; `interactiveShell` with the login PATH, core `main/platform`) in the session's `cwd` with its variables
  (`agentEnv`: global < project < environment, plus `RENSHI_*`), `TERM=xterm-256color`. A shell lives until it exits, is
  closed, its session is deleted (`closeSession`, from `SessionManager.delete`, which waits for the shells' exit, 2 s
  at most, before removing the folder) or the app quits (`closeAll` on `will-quit`). An exited shell stays listed with
  its code and takes no more keys.
- What runs in each live shell is looked at every `RUNNING_MS` (1 s, while there is one): node-pty's foreground
  process name, when it is not the shell's own; for Run's shell, its command (it ends with it; Windows names only the
  shell). A change is a `running` event.
- Output goes out once per frame (`FLUSH_MS` 16 ms, sooner at `FLUSH_BYTES` 64 KB, always before `exit`) and is kept
  when it goes, so a view reading `output()` meanwhile never gets it twice. The last 256 KB (`SCROLLBACK`, chunks
  trimmed from the front) let a view that comes back redraw it.

## Seams

- `shared/`: `TerminalInfo`, and the IPC contract `terminalContract` (`window.api.terminal`, in `CONTRACTS`): calls
  `list`, `create(sessionId, command?)`, `output`, `close` (invoke) and `write`, `resize` (send); events `data
  { terminalId, data }`, `exit { terminalId, code }` and `running { terminalId, running? }` on `app:event` (they were the `terminal:data` / `terminal:exit`
  channels).
- `main/terminals.ts`: `TerminalManager(pty, events)` on a `Pty` (the user's shell + a pseudo-terminal);
  `main/node-pty.ts`: `nodePty`, the app's (node-pty loaded on the first shell, its prebuilt spawn-helper made
  executable). `main/terminalHandlers({ terminals, place })`: `place` gives a session's folder and variables. Main's
  `index.ts` builds one manager with the contract's emitter.
- `renderer/`: `TerminalPanel`, `CloseTerminalDialog` and `useSessionTerminals` (the entry), `TerminalView` (drawn again from `output()` each
  time the pill shows), `terminalClient`.
- Tests (Node): the manager on a fake pty and fake timers (output kept and capped, one event per frame, exit, what
  runs, close / closeSession / closeAll) and the handlers.

## Still outside this folder

The Terminal pill, ⌘J (`SHORTCUTS.toggleTerminal`) and the Run menu command (the panel reads Run's label from `SHORTCUTS` itself), and the run
command's setting (core).

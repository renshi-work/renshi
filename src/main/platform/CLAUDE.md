# Platform

What differs between macOS, Windows and Linux (`index.ts`), the git and `gh` CLI wrappers (`git.ts`) and a folder's marks. Main code
never compares `process.platform` itself: it uses `isMac` / `isWindows` / `isLinux` from here (an ESLint rule outside
tests). The folder is plain Node: ESLint keeps
Electron, the settings and the rest of main out of it (only `shared/` comes in).

- PATH: `adoptUserPath` / `refreshPath` take the login shell's PATH on macOS and Linux, the registry's on Windows;
  `findOnPath` honours PATHEXT.
- Tools: `locateTool` / `toolPath` (`ToolId` = the agents + `git`, binaries `TOOL_BINARIES`) honour `Settings.executables` through
  `setToolOverrides`, registered at the top of main's `index.ts`. An agent is its newest executable install that
  answers `--version`, since the PATH's first can be stale or a broken npm stub. `versions.ts`: `olderThan` compares
  versions as semver (pre-releases included), `inRange` reads an `engines` range.
- Updating an agent: `updateCommand` goes by what installed the copy in use (`updateArgs`: Homebrew, WinGet, npm with its
  `--prefix`, pnpm, bun), else `installCommand`, which updates Claude Code's own install in place.
- Spawning: Windows `.cmd` / `.bat` shims go through cmd.exe (`spawnable`; Node refuses to spawn them directly) with
  cross-spawn 8's escaping (`batchSpawn` in `cmd.ts`, adapted since it no longer exports its parser; `cmd.test.ts`
  holds its advisories' vectors; a line break, or a quote, `^` or `%` in the shim's path, throws, and `newestInstall` takes
  such a shim as not answering), `cmdShimTarget` reads one's target, `killTree` uses `taskkill /T` on Windows. `groupSpawn` /
  `killGroup`: a process group off Windows, so stopping it (jobs, setup scripts) reaches what it started; `killGroupLater`
  does so from a process of its own, for what must end after Renshi quit. `programSpawn` runs an npm shim's script with
  node directly (no cmd.exe quoting, no line limit).
- Marks (`folder-marks.ts`): `FolderMarks.mark` writes the folder (uncommitted and untracked files, not the ignored ones) as a Git
  tree with a copy of the user's index and an object folder of ours that borrows the repository's, so their index, refs,
  stash and objects stay as they are. Untracked files over 50 MB and repositories inside the folder are left out. On a
  repository of 50,000 files: under 1 s for the first mark, then about 0.1 s.
- Shells: `userShell` / `shellScript` / `interactiveShell` / `shellInvocation` (PowerShell on Windows, with
  `-EncodedCommand`; `psQuote` doubles the curly single quotes too); `runInTerminal` opens Terminal (a `.command` file, never AppleScript), a PowerShell window or the first Linux terminal found.
- JSON files (`json-file.ts`): every store whose loss is the user's data writes with `writeJsonAtomic` /
  `writeFileAtomic` (temp file, fsync, rename; Windows writes in place when the rename is refused) and reads with
  `readJson(file, { fallback, guard })`: a file that will not parse or fails its shape guard is renamed aside to
  `<name>.corrupt-<time>` (newest 3 kept) and `setCorruptListener` hears of it (main's `index.ts` names those found
  at launch, notifications.json included, in one dialog); `cache: true` only logs.
- Windows locks (`locked.ts`): `retryLocked` runs a sync `fs` call again on EPERM / EACCES / EBUSY (OneDrive or an
  antivirus holding a folder just made, ≈750 ms at worst); `isLocked` tells such an error.
- GitHub: `githubSignIn` gives gh's login or why there is none (`missing`, `signed-out`, `expired`, `offline`, from
  `ghProblem`); `githubUser` is its login alone. `githubRepoAccess` tells push, read, no such
  repository or an expired sign-in.
- Copied files on Windows (`clipboard.ts`): `copyFilesToClipboard` runs Windows PowerShell 5.1's `Set-Clipboard
  -LiteralPath` (Electron cannot write CF_HDROP; `pwsh`'s takes text only).
- Claude Code on Windows needs `CLAUDE_CODE_GIT_BASH_PATH` (`gitBashPath`).
- macOS's Screen Recording leave: `screenRecordingAllowedNow` asks from a new `osascript` (the app's own answer
  stays as it was at launch).
- The agents' SDKs spawn without a shell, so the agents feature resolves each npm shim itself
  (`src/features/agents/main/CLAUDE.md`).

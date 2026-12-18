# Changes

The session folder's git state and its GitHub pull request: the Changes tab of the session workspace, the branch's
status under the message box (`BranchStatus`), and the git polling both read.

## Behaviour

- Polling (`useWorkspaceStatus`, called once by core's `SessionView`): git status every 3 s while the window is
  visible (the same object kept when nothing changed, so nothing re-renders; a failed call keeps the last state, null
  only before any), the pull request every 45 s and again
  whenever the branch, its upstream or its unpushed count changes. One call at a time each (`singleFlight`: a refresh
  asked meanwhile runs once after), the next tick counted from the last call's end (`poll`). `SessionView` passes
  `status` / `pr` to each chat's `PlaceLine` and `status` / `onGitChanged` (user actions: both) to the workspace
  (Changes, Files).
- While agents work (`gitRefreshFor`, in `WorkspacePanel`): a call that may write (not read, search, browser or web)
  ending refreshes the status only; a turn's end refreshes the pull request (an agent's `gh pr create`).
- Status (`gitStatus`): `git status --porcelain=v2 --branch -z --untracked-files=all` plus `git diff HEAD --numstat`;
  without an upstream (a fresh separate copy), or with one deleted since, the unpushed count is the commits since the session's base. Null outside
  git. Diffs (`fileDiff`): against HEAD with renames, an untracked file against nothing, a repository without a commit
  against the index.
- Changes tab (`ChangesPanel`): a list of files (their git letter and colour), one file's diff (`DiffView`), and under
  the uncommitted files `CommitBox` (commit exactly the ticked files, or commit and push; the place line's Commit…
  focuses its message: `commitFocus`; hidden, not unmounted, in the other views, so its message stays; pushing is a second call,
  its failure a toast). In a project folder the button reads
  "Commit n files to ‹branch›". Committing stages new, changed and deleted files alike (`git add` / `git rm --cached`)
  and leaves every other file as it is.
- What it lists (`ChangesView`, `changes-view.ts`): **Uncommitted**, **All changes** (since the branch left its target,
  committed or not, untracked files included) or one commit's files. `shownView` is the rule: the user's pick (kept per
  session until Renshi quits) while it has something to show (Uncommitted: always, an empty list on a clean tree; a commit: while git can read it, listed or not), else Uncommitted while there are files, else All changes.
  What leads to the tab for the latest work (both counts of the place line, Commit…, Files' Diff) drops the pick
  (`showLatestChanges`). "No changes yet" fills the tab only for a separate copy
  whose base is known, with no file, no commit and no target chosen (`nothingChanged`): elsewhere the menu stays, to pick another target.
- The list's header names the view beside two buttons: flat list or folders (`changeRows`; `renshi:changes-layout`, one
  choice for every session) and "⋮" (`ChangesMenu`): the target branch, the views with their number of files, the
  commits (the newest 200, "Not pushed" when no remote has them).
- Target branch: what All changes compares with, from their merge base. Unset (`SessionMeta.targetBranch`) it is the
  separate copy's base; in the project folder the branch's upstream if it still exists, else the repository's
  default, else none (no remote: only uncommitted files until the user picks a branch). It never changes the
  pull request's base. The commits listed are a separate copy's since its base, whatever the target; in the project
  folder those since the target chosen, else since the default (and either way from the other when one is gone). `useBranchChanges` reads again
  when the git status or the target changes.
- `BranchStatus`, at the right of core's `PlaceLine` in every chat: muted text, the PR number as an `info` link, the
  short state from `branchState` (local work first: conflicts, "3 changes", "1 commit to push", both buttons that show
  the Changes tab, `onShowChanges`; then the PR's), CI checks in a popover, and one `outline` action (busy and error in
  `useBranchWork`, held by `SessionView`): Commit… / Push / Create PR (or draft) / Ready for review / Merge (squash,
  merge or rebase) / ask the agent (fix checks, resolve conflicts). Those last are hidden in a project folder shared
  with another open chat or a `folderPeers` session (they end in "commit and push"). `sessionBranch` names the branch
  (git's, "‹sha› (detached)" on a detached HEAD, the worktree's own until the first status).
- Pull requests through the gh CLI and the user's sign-in (`gh pr view --json`, `create --fill` against the session's
  base, `merge`, `ready`); without GitHub, gh or a sign-in the line says why (`pullRequestFailure`).

## Seams

- `shared/`: `GitStatus`, `GitFile`, `PullRequest`, `PullRequestInfo`, `CiCheck`, `MergeMethod`, `BranchChanges`, `DiffRange`, and the IPC contract
  `changesContract` (`window.api.changes`, in `CONTRACTS`, all `invoke`): `status`, `branchChanges`,
  `commitFiles`, `branches`, `setTargetBranch`, `diff(sessionId, file, range?)`, `commit(sessionId,
  message, paths)`, `push`, `pullRequest`, `createPullRequest(sessionId, draft)`, `mergePullRequest(sessionId,
  method)`, `markReady`. No events. Apps read `status` only, as `@renshi/app`'s deprecated `api.gitStatus`.
- `main/branch-changes.ts`: everything since the target, the commits, a commit's files and diffs, the branches.
- `main/git.ts` (status, diff, commit, push; `parseStatus` / `parseNumstat` pure) and `main/pr.ts` (`parsePullRequest`,
  `pullRequestFailure`, `pullRequestStateOf` pure; `pullRequestState`: `--json state` alone, the session's turn-end read), both on core's `runTool` (`main/platform/git.ts`, which stays core: worktrees use it).
  `main/ops.ts`: `ChangesGit`, the operations the handlers run (`nodeGit` in the app).
- `main/changesHandlers({ folder, setTargetBranch, git, pullRequestSeen, branchSeen, pullRequestMerged })`: registered by `main/index.ts`; `folder`
  gives a session's `cwd`, base and target branch (`setTargetBranch` keeps it: `Session.setTargetBranch`); each pull request read and merge is told to the session
  (`Session.pullRequestSeen`, which settles it as a pull request it saw open closes), each status's branch too
  (`Session.syncCheckedOut`: a checkout from the Terminal reaches the sidebar). No session slice.
- `renderer/`: `changesTab` (`ChangesTabContext`: `status`, `onGitChanged`, `commitFocus`), `showLatestChanges`, `BranchStatus`,
  `useBranchWork`, `useWorkspaceStatus`, `sessionBranch`, `STATUS_LETTER` / `STATUS_TONE` (also the Files tab's),
  `changesClient`; `lib.ts` holds the pure helpers (`branchState`, `parseDiff`, `commitPaths`, prompts).
- Tests (Node): the status, numstat and pull request parsers, push and the branch's changes on temp repositories with a local bare remote, the
  handlers on a fake `ChangesGit`, the renderer's `branchState`, `parseDiff`, `sessionBranch`, `shownView`, `changeRows`.

## Still outside this folder

The Changes tab's id, label and default slot (shared/core/workspace-tabs.ts); `PlaceLine` and the `commit`
`WorkspaceRequest` (core); `SessionMeta.targetBranch` (core's session, which saves it).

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
  without an upstream (a fresh separate copy) the unpushed count is the commits since the session's base. Null outside
  git. Diffs (`fileDiff`): against HEAD with renames, an untracked file against nothing, a repository without a commit
  against the index.
- Changes tab (`ChangesPanel`): the uncommitted files (their git letter and colour, the files an agent of the session
  wrote marked, `touchedFiles`), one file's diff (`DiffView`), and `CommitBox` (commit exactly the ticked files, or
  commit and push; the place line's Commit… focuses its message: `commitFocus`). In a project folder the button reads
  "Commit n files to ‹branch›". Committing stages new, changed and deleted files alike (`git add` / `git rm --cached`)
  and leaves every other file as it is.
- `BranchStatus`, at the right of core's `PlaceLine` in every chat: muted text, the PR number as an `info` link, the
  short state from `branchState` (local work first: conflicts, "3 changes" (a button, `onShowChanges`: the Changes
  tab), "1 commit to push"; then the PR's), CI checks in a popover, and one `outline` action (busy and error in
  `useBranchWork`, held by `SessionView`): Commit… / Push / Create PR (or draft) / Ready for review / Merge (squash,
  merge or rebase) / ask the agent (fix checks, resolve conflicts). Those last are hidden in a project folder shared
  with another open chat or a `folderPeers` session (they end in "commit and push"). `sessionBranch` names the branch
  (git's, "‹sha› (detached)" on a detached HEAD, the worktree's own until the first status).
- Pull requests through the gh CLI and the user's sign-in (`gh pr view --json`, `create --fill` against the session's
  base, `merge`, `ready`); without GitHub, gh or a sign-in the line says why (`pullRequestFailure`).

## Seams

- `shared/`: `GitStatus`, `GitFile`, `PullRequest`, `PullRequestInfo`, `CiCheck`, `MergeMethod`, and the IPC contract
  `changesContract` (`window.api.changes`, in `CONTRACTS`, all `invoke`): `status`, `diff`, `commit(sessionId,
  message, paths, push)`, `push`, `pullRequest`, `createPullRequest(sessionId, draft)`, `mergePullRequest(sessionId,
  method)`, `markReady`. No events. Apps read `status` only, as `@renshi/app`'s deprecated `api.gitStatus`.
- `main/git.ts` (status, diff, commit, push; `parseStatus` / `parseNumstat` pure) and `main/pr.ts` (`parsePullRequest`,
  `pullRequestFailure`, `pullRequestStateOf` pure; `pullRequestState`: `--json state` alone, the session's turn-end read), both on core's `runTool` (`main/platform/git.ts`, which stays core: worktrees use it).
  `main/ops.ts`: `ChangesGit`, the operations the handlers run (`nodeGit` in the app).
- `main/changesHandlers({ folder, git, pullRequestSeen, branchSeen, pullRequestMerged })`: registered by `main/index.ts`;
  `folder` gives a session's `cwd` and base branch; each pull request read and merge is told to the session
  (`Session.pullRequestSeen`, which settles it as a pull request it saw open closes), each status's branch too
  (`Session.syncCheckedOut`: a checkout from the Terminal reaches the sidebar). No session slice.
- `renderer/`: `changesTab` (`ChangesTabContext`: `status`, `onGitChanged`, `touched`, `commitFocus`), `BranchStatus`,
  `useBranchWork`, `useWorkspaceStatus`, `sessionBranch`, `touchedFiles`, `STATUS_LETTER` / `STATUS_TONE` (also the Files tab's),
  `changesClient`; `lib.ts` holds the pure helpers (`branchState`, `parseDiff`, `commitPaths`, prompts).
- Tests (Node): the status, numstat and pull request parsers, push on a temp repository with a local bare remote, the
  handlers on a fake `ChangesGit`, the renderer's `branchState`, `parseDiff`, `sessionBranch`, `touchedFiles`.

## Still outside this folder

The Changes tab's id, label and default slot (shared/core/workspace-tabs.ts); `PlaceLine` and the `commit`
`WorkspaceRequest` (core); the files an agent touched are computed by core's `WorkspacePanel` from the transcript.

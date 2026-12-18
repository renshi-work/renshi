# Projects

`projects.ts` (the project list, `userData/projects.json`) and `worktrees.ts` (a session's separate copy, its branch,
the setup script). Environments, variables and HTTP sign-in are project settings: their model is in
`src/shared/core/` (`environments.ts`, `http-sign-in.ts`, `app-variables.ts`) and `src/shared/variables.ts`, their
rules in `src/main/settings/`, their pages in `src/renderer/src/settings/`; all of it is described here.

## Projects

Projects are first-class. "Open project" takes a folder (a subfolder or worktree resolves to the repository's main
checkout), "Clone from GitHub" uses `gh` and falls back to `git clone`. A folder that becomes a repository (`git init`)
is one from the first git read of its session that finds a branch (`noticeRepository`, once a minute at most), never the
other way. Project settings (`Settings.projects`, keyed
by project path) hold environments, shared variables, app repository, project instructions (`instructions`, formerly
"Testing notes"), setup script and run command.

## Where a session works

- A session in a git project works in one of two places, and never moves between them once started:
  - a **separate copy**: its own worktree and branch off the environment's branch (`SessionMeta.project` = the main
    checkout, `cwd` = the worktree, `worktree` = branch and base; placeholder branches are renamed after the first
    message; deleting the session removes the worktree);
  - the **project folder**: `cwd` is the project's own path, `worktree` unset, on whatever branch is checked out. Renshi
    never creates, switches or fetches a branch there; several sessions may share it; the setup script never runs
    there and `run_setup_script` refuses.
- **No project** (`NO_PROJECT`, `src/shared/core/no-project.ts`, stored in `SessionMeta.project`; Create app, Edit with
  the agent): `cwd` = `<noProjectDir>/<id>` (`~/renshi/no-project`, `RENSHI_NO_PROJECT_DIR` for try runs), made by
  `makeNoProjectFolder` (`src/main/sessions/place.ts`) with the session, refused inside a git repository; no
  environment, copy or setup script; global variables only, `RENSHI_ROOT_PATH` = the folder. Never a project: `adoptLegacyFolders` skips it, `removeProject` refuses it, no settings
  action may write `projects['no-project']`. Deleting the session removes its folder (only inside `noProjectDir()`).
- A separate copy's branch (`CopyBranch`, chosen before the first message, made at it): a new branch from the
  environment's default, or from a branch the user picked (`pickedBase`: origin's unless the local one has commits
  origin lacks; saved with `Worktree.baseChosen`), or an **existing branch** picked up as it is (`pickUpWorktree`; one
  only on origin becomes a local branch following it). An existing branch (`Worktree.existing`) is never deleted or
  renamed; one checked out anywhere is refused. `projects.branchList` lists the branches with where each is checked out.
- Words: "separate copy" and "project folder" in prose; the picker reads **Work in project folder** / **Create a
  separate copy**, then **Start a new branch from…** / **Pick up an existing branch…**; "worktree" is only a gloss in
  Project settings.
- Non-git projects are always the project folder and show no choice; so is a repository with no commit yet
  (`hasCommits`) until its first commit.
- The project's default is `ProjectSettings.worktrees` (true = separate copy; user-only for the agent);
  `CreateSessionOptions.worktree` overrides it per session (the new session page's picker, starting from the default).
- Each session keeps its own files under `.renshi/sessions/<id>/` and `.context/sessions/<id>/` of its folder
  (`SessionMeta.files: 'session'`, paths in `src/shared/core/session-files.ts`), so sessions sharing the project folder
  never see or overwrite each other's; older sessions keep the top of `.renshi` / `.context` (no migration). Deleting a
  project-folder session removes exactly its two folders. `folderPeers` = the other project-folder sessions with the
  same `cwd` whose agent is running or waiting now.
- A folder's `.vqa/` (the app's old name) moves to `.renshi/` as the sessions load, the paths saved in them read
  anew (`src/main/sessions/legacy-files-folder.ts`); where it cannot, the checks accept both names (`FILES_FOLDERS`).

## Environments

- A project has `environments` (`ProjectEnvironment`: name, branch, url, variables, HTTP sign-ins) and a
  `defaultEnvironment`; `projectEnvironments` synthesizes a "Default" one when none are saved. Every session runs
  against one (`SessionMeta.environment` = id + name snapshot): its separate copy branches off the environment's
  branch, its browser opens the environment's URL.
- Variables merge global < project (shared) < environment (`sessionVariables` / `agentEnv` in
  `src/main/settings/session.ts`), plus the app's own `RENSHI_ROOT_PATH`, `RENSHI_WORKSPACE_PATH`, `RENSHI_ENVIRONMENT`,
  `RENSHI_APP_URL` (the prefix is reserved, nothing overrides them). They reach the agent, the setup script,
  terminals / Run and test runs.
- `appRepository` (optional) is the app's source when the project only holds tests: the agent is told it may read it,
  and Claude and Copilot get it as an additional directory.

## HTTP sign-in (Basic Auth)

- `ProjectEnvironment.httpSignIns`: an address (origin + optional path scope) and a username and password that are
  always variable names, never typed values. Matching (`http-sign-in.ts`): exact origin, the path or a page under it,
  longest path wins.
- The browser answers a tab's `login` event for basic / digest only, never for proxies, and only on the first attempt,
  so a refusal is not retried; changed sign-ins clear the partition's auth cache. The briefing lists sites and variable
  names and points at Playwright `httpCredentials`.
- The editor offers the environment's variables; "New variable" declares `HTTP_USERNAME` / `HTTP_PASSWORD` in the
  environment and opens that cell on the Variables tab.

## Variables

- Model in `src/shared/variables.ts`: scopes `global` / `project` / `env:<id>`; a session gets environment > project >
  global. An empty value is a declaration and never hides a wider value. Description and secret belong to the name:
  secret anywhere = secret everywhere. Unchanged scopes are never written.
- Cell states (`variableTable`): set / inherited / missing / declared / empty; "missing" = declared on the chain, or
  used by an HTTP sign-in, with no value reaching it.
- The project page's Variables tab is the grid (rows × All projects · All environments · each environment, edited in place,
  import from .env, a read-only "Set by Renshi" section); Settings → Variables (page id `environment`) is the one-column
  version. Targets `var:<NAME>:<scope>` open a cell. Secret values are still in settings.json.

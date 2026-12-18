/**
 * Projects, their environments and variables, and their settings.
 */
import type { ProjectBrowserIdentity, SiteView } from '../../features/browsers/shared'
import type { ProjectTests } from '../../features/tests/shared'

/** A folder the user added. Sessions in a git repository get their own worktree. */
export interface Project {
  /** Absolute path of the main checkout (the repository root for git projects). */
  path: string
  name: string
  addedAt: number
  git: boolean
  /** "owner/repo" when the origin remote is on GitHub. */
  github?: string
  /** The test framework found in the project, when there is one. Detected when added and at each launch. */
  tests?: ProjectTests
}

/** Where a branch is checked out, so no other copy can take it: the project folder, a session's copy, another folder. */
export type BranchUse = { kind: 'folder' } | { kind: 'session'; id: string; title: string } | { kind: 'worktree'; path: string }

/** A branch of a project, by its name without "origin/" (`projects.branchList`). */
export interface BranchRow {
  name: string
  /** It exists locally. */
  local: boolean
  /** It exists on origin. */
  remote: boolean
  /** Checked out there; unset: free. */
  usedBy?: BranchUse
}

export interface GithubRepo {
  nameWithOwner: string
  description?: string
  url: string
  updatedAt: string
}

export interface EnvVar {
  key: string
  value: string
  /** What the variable is for. Given to the agent with the name, so it knows when to use it. */
  description?: string
  /**
   * Secret values never reach the agent: it sees the name and description, and types the name in
   * browser fields to have the value filled in. Non-secret values are shown to it. Default: secret.
   * A name secret at any scope is secret everywhere (see shared/variables.ts).
   */
  secret?: boolean
  /** Declared by the agent (the `project` tools), which never sets a value: the user enters it. */
  declaredBy?: 'agent'
}

/**
 * A place the app under test runs, e.g. "Staging". Every session runs against one:
 * its worktree branches off `branch`, its browser opens `url`, and its variables are set.
 */
export interface ProjectEnvironment {
  id: string
  name: string
  /** Branch session worktrees start from (its origin copy when there is one). Empty: the remote's default branch. */
  branch?: string
  /** Opened in the session's browser and given to the agent. */
  url?: string
  /** Specific to this environment; override the project's shared variables. */
  env?: EnvVar[]
  /** Sites of this environment behind the browser's own sign-in pop-up (HTTP Basic Auth). */
  httpSignIns?: HttpSignIn[]
}

/**
 * HTTP sign-in for one site, or one page and the pages under it. The embedded browser answers the
 * site's sign-in pop-up with it (see src/shared/core/http-sign-in.ts for the matching rule). The
 * credentials are always variables, so the agent knows them by name and test code can read them.
 */
export interface HttpSignIn {
  id: string
  /** `scheme://host[:port]`, plus a path when it only covers that page and the pages under it. */
  address: string
  /** Name of the variable holding the username; empty until one is picked. */
  username: string
  /** Name of the variable holding the password; empty until one is picked. */
  password: string
}

/** Settings that apply to every session started in one project folder. */
export interface ProjectSettings {
  /** Never empty once saved; projects without any get a "Default" one (see shared/core/environments.ts). */
  environments?: ProjectEnvironment[]
  /** ProjectEnvironment.id preselected for new sessions. Default: the first environment. */
  defaultEnvironment?: string
  /** Folder of the app's own source code when it lives outside the project; the agent may read it. */
  appRepository?: string
  /** "Project instructions", at the end of every chat's briefing: test accounts, important flows, things to avoid. */
  instructions?: string
  /** Shared by every environment of the project: added to (and overriding) the global variables. */
  env?: EnvVar[]
  /** Give each session its own git worktree (git projects only). Default true. */
  worktrees?: boolean
  /** @deprecated Moved into the default environment (`url`); only read to migrate. */
  startUrl?: string
  /** @deprecated Moved into the default environment (`branch`); only read to migrate. */
  baseBranch?: string
  /** Shell script run in each new worktree, e.g. installing dependencies and copying .env files. */
  setupScript?: string
  /** Command the Run button starts in a terminal, e.g. "pnpm dev". */
  runScript?: string
  /** Before the Testing app: the Playwright config chosen, relative to the project. Testing's setting `config` started from it. */
  testConfig?: string
  /** Values of app skills' `{{param}}` placeholders for this project: AppSkill.id → parameter → value. */
  skillValues?: Record<string, Record<string, string>>
  /** The app's browser identities this project uses (in the + menu and the agent's briefing), in order. */
  browserIdentities?: ProjectBrowserIdentity[]
  /** The user's shortcuts to pages on an identity ("Add as a view"), in the order they were added. */
  siteViews?: SiteView[]
  /** The project's avatar: up to two letters and one of the eight project colours (1–8). Unset: worked out from the name and path. */
  avatar?: ProjectAvatarSettings
  /** Kept at the top of the sidebar's project menu. */
  pinned?: boolean
  /** Its chats send traces while Settings → Tracing is on Selected projects (features/tracing). Default off. */
  traced?: boolean
}

export interface ProjectAvatarSettings {
  letters?: string
  /** 1–8: the `project-<n>` colour token. */
  color?: number
}

/** Project settings that are a single text value (set_setup_script, set_run_command…). */
export type ProjectTextField = 'setupScript' | 'runScript' | 'instructions' | 'appRepository' | 'testConfig'

/** Where a variable is set: every project, the project (shared by its environments), or one environment. */
export type VariableScope = 'global' | 'project' | `env:${string}`

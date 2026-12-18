import type { ProjectsCalls } from '../../shared/contracts/projects'
import type { BranchRow, GithubRepo, Project } from '../../shared/core/projects'
import type { Handlers } from '../../shared/ipc-contract'
import type { Track } from '../../shared/core/telemetry-events'

/** What the `projects` handlers need from the app. */
export interface ProjectsHandlersDeps {
  list(): Project[]
  add(path: string): Promise<Project>
  clone(repo: string, parentDir: string): Promise<Project>
  /** Deletes the project's sessions and forgets it (SessionManager.removeProject). */
  remove(path: string): Promise<void>
  /** A project added to the app, if `path` is one. */
  project(path: string): Project | undefined
  /** Opens a folder in the file manager; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  git: {
    defaultBase(path: string, branch?: string): Promise<string>
    checkedOut(path: string): string | undefined
    hasCommits(path: string): Promise<boolean> | boolean
    branches(path: string): Promise<string[]>
    /** With where each branch is checked out. */
    branchList(path: string): Promise<BranchRow[]>
    /** Fetches origin; whether it answered. */
    fetchBranches(path: string): Promise<boolean>
  }
  githubRepos(): Promise<{ repos: GithubRepo[]; error?: string }>
  githubUser(): Promise<string | null>
  /** Opens a terminal running `gh auth login`. */
  signInGithub(): Promise<void>
  track: Track
}

/** Main's side of `window.api.projects`. Git is only asked about projects that are git repositories. */
export function projectsHandlers(deps: ProjectsHandlersDeps): Handlers<ProjectsCalls> {
  const git = (path: string) => !!deps.project(path)?.git
  return {
    list: () => deps.list(),
    add(path) {
      deps.track('project_added', { source: 'folder' })
      return deps.add(path)
    },
    clone(repo, parentDir) {
      deps.track('project_added', { source: 'github' })
      return deps.clone(repo, parentDir)
    },
    remove: (path) => deps.remove(path),
    async reveal(path) {
      if (!deps.project(path)) throw new Error('Unknown project.')
      const error = await deps.openPath(path)
      if (error) throw new Error(error)
    },
    defaultBase: (path, branch) => (git(path) ? deps.git.defaultBase(path, branch) : null),
    checkedOut: (path) => (git(path) ? (deps.git.checkedOut(path) ?? null) : null),
    hasCommits: (path) => (git(path) ? deps.git.hasCommits(path) : false),
    branches: (path) => (git(path) ? deps.git.branches(path) : []),
    branchList: (path) => (git(path) ? deps.git.branchList(path) : []),
    fetchBranches: (path) => (git(path) ? deps.git.fetchBranches(path) : false),
    githubRepos: () => deps.githubRepos(),
    githubUser: () => deps.githubUser(),
    signInGithub: () => deps.signInGithub()
  }
}

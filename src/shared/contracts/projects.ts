import type { BranchRow, GithubRepo, Project } from '../core/projects'
import { defineContract } from '../ipc-contract'

/** The projects and their git folders, and the GitHub CLI: `window.api.projects`. */
export interface ProjectsCalls {
  list(): Promise<Project[]>
  /** Adds a folder; a folder inside a git repository adds the repository root. */
  add(path: string): Promise<Project>
  /** Clones a GitHub repository (URL or owner/repo) into `parentDir` and adds it. */
  clone(repo: string, parentDir: string): Promise<Project>
  /** Deletes the project's sessions and worktrees and forgets it. The folder itself is kept. */
  remove(path: string): Promise<void>
  /** Opens a project's folder in the OS file manager. */
  reveal(path: string): Promise<void>
  /** What a new worktree of this project would start from, for `branch` (an environment's) or the remote's default. */
  defaultBase(path: string, branch?: string): Promise<string | null>
  /** The branch checked out in a git project's own folder ("‹sha› (detached)" on a detached HEAD), null otherwise. */
  checkedOut(path: string): Promise<string | null>
  /** A git project with at least one commit (a separate copy needs one to branch from); false otherwise. */
  hasCommits(path: string): Promise<boolean>
  /** Local and origin branch names of a git project, without the "origin/" prefix. */
  branches(path: string): Promise<string[]>
  /** The branches of a git project with where each is checked out (the new session's branch picker); [] otherwise. Rejects with git's words. */
  branchList(path: string): Promise<BranchRow[]>
  /** Fetches origin's branches (at most once a minute per project); whether the remote answered. False for a project that is not git. */
  fetchBranches(path: string): Promise<boolean>
  /** The signed-in GitHub CLI user's repositories, most recently updated first. */
  githubRepos(): Promise<{ repos: GithubRepo[]; error?: string }>
  /** The GitHub CLI login, if signed in. */
  githubUser(): Promise<string | null>
  /** Opens a terminal running `gh auth login`. */
  signInGithub(): Promise<void>
}

export interface ProjectsEvents {
  /** The project list changed (added, removed, its tests detected…). */
  changed: { projects: Project[] }
}

export const projectsContract = defineContract<ProjectsCalls, ProjectsEvents>('projects', {
  calls: {
    list: 'invoke',
    add: 'invoke',
    clone: 'invoke',
    remove: 'invoke',
    reveal: 'invoke',
    defaultBase: 'invoke',
    checkedOut: 'invoke',
    hasCommits: 'invoke',
    branches: 'invoke',
    branchList: 'invoke',
    fetchBranches: 'invoke',
    githubRepos: 'invoke',
    githubUser: 'invoke',
    signInGithub: 'invoke'
  },
  events: { changed: true }
})

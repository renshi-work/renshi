/**
 * The changes feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

export type GitFileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'

/** One uncommitted file in the session's folder. */
export interface GitFile {
  /** Relative to the session's cwd. */
  path: string
  /** Renames only. */
  oldPath?: string
  status: GitFileStatus
  /** Some of its changes are already in the index. */
  staged: boolean
  additions?: number
  deletions?: number
}

export interface GitStatus {
  /** Null when HEAD is detached. */
  branch: string | null
  /** The commit checked out, abbreviated (shown for a detached HEAD). */
  head?: string
  upstream?: string
  /** Commits ahead of / behind the upstream. */
  ahead: number
  behind: number
  /** What the session's worktree branched from, e.g. "origin/main". */
  base?: string
  /** Commits not on the remote yet: ahead of the upstream, or since `base` before the first push. */
  unpushed: number
  files: GitFile[]
}

export interface CiCheck {
  name: string
  workflow?: string
  state: 'pending' | 'pass' | 'fail' | 'skipped'
  url?: string
}

export interface PullRequest {
  number: number
  url: string
  title: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  isDraft: boolean
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | ''
  baseRefName: string
  checks: CiCheck[]
}

export interface PullRequestInfo {
  /** Null when the branch has no pull request (or it cannot be known). */
  pr: PullRequest | null
  /** Why pull requests cannot be shown at all. */
  unavailable?: 'no-github' | 'no-gh' | 'no-auth'
  error?: string
}

export type MergeMethod = 'squash' | 'merge' | 'rebase'

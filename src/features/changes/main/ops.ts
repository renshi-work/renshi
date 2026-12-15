import { branchChanges, commitFiles, compareBranches, rangeDiff } from './branch-changes'
import { commit, fileDiff, gitStatus, push } from './git'
import { createPullRequest, markReady, mergePullRequest, pullRequest, pullRequestState } from './pr'

/** git and gh in a session's folder: what the handlers run. */
export interface ChangesGit {
  status: typeof gitStatus
  branchChanges: typeof branchChanges
  commitFiles: typeof commitFiles
  branches: typeof compareBranches
  diff: typeof fileDiff
  rangeDiff: typeof rangeDiff
  commit: typeof commit
  push: typeof push
  pullRequest: typeof pullRequest
  pullRequestState: typeof pullRequestState
  createPullRequest: typeof createPullRequest
  mergePullRequest: typeof mergePullRequest
  markReady: typeof markReady
}

/** The user's git and gh (core's `runTool`). */
export const nodeGit: ChangesGit = {
  status: gitStatus,
  branchChanges,
  commitFiles,
  branches: compareBranches,
  diff: fileDiff,
  rangeDiff,
  commit,
  push,
  pullRequest,
  pullRequestState,
  createPullRequest,
  mergePullRequest,
  markReady
}

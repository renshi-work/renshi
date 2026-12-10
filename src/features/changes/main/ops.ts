import { commit, fileDiff, gitStatus, push } from './git'
import { createPullRequest, markReady, mergePullRequest, pullRequest, pullRequestState } from './pr'

/** git and gh in a session's folder: what the handlers run. */
export interface ChangesGit {
  status: typeof gitStatus
  diff: typeof fileDiff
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
  diff: fileDiff,
  commit,
  push,
  pullRequest,
  pullRequestState,
  createPullRequest,
  mergePullRequest,
  markReady
}

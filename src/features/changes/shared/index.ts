import { defineContract } from '../../../shared/ipc-contract'
import type { GitFile, GitStatus, MergeMethod, PullRequestInfo } from './types'

export type * from './types'

/**
 * What the renderer asks of main about the session folder's git state and its pull request: `window.api.changes`.
 * Everything runs in the session's folder (its separate copy, or the project folder).
 */
export interface ChangesCalls {
  /** The branch, its sync state and every uncommitted file; null outside git. */
  status(sessionId: string): Promise<GitStatus | null>
  /** Unified diff of one file against HEAD (an untracked one against nothing). */
  diff(sessionId: string, file: GitFile): Promise<string>
  /** Commits exactly `paths`, then pushes when asked. */
  commit(sessionId: string, message: string, paths: string[], push: boolean): Promise<void>
  /** Pushes the branch, setting its upstream on the first push. */
  push(sessionId: string): Promise<void>
  /** The branch's pull request (gh), or why it cannot be shown. */
  pullRequest(sessionId: string): Promise<PullRequestInfo>
  /** Pushes, opens a pull request against the session's base branch and returns its URL. */
  createPullRequest(sessionId: string, draft: boolean): Promise<string>
  mergePullRequest(sessionId: string, method: MergeMethod): Promise<void>
  /** A draft pull request becomes ready for review. */
  markReady(sessionId: string): Promise<void>
}

export const changesContract = defineContract<ChangesCalls>('changes', {
  calls: {
    status: 'invoke',
    diff: 'invoke',
    commit: 'invoke',
    push: 'invoke',
    pullRequest: 'invoke',
    createPullRequest: 'invoke',
    mergePullRequest: 'invoke',
    markReady: 'invoke'
  }
})

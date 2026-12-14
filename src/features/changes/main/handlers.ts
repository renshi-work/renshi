import type { Handlers } from '../../../shared/ipc-contract'
import type { ChangesCalls } from '../shared'
import type { ChangesGit } from './ops'
import { pullRequestStateOf, type PullRequestState } from './pr'

/** Where a session works: its folder, and for a separate copy the branch it left (unpushed commits, the PR's base). */
export interface SessionFolder {
  cwd: string
  base?: string
}

/** What the IPC handlers need from the app. */
export interface ChangesHandlersDeps {
  /** The folder of a session (throws when it is gone). */
  folder(sessionId: string): SessionFolder
  /** git and gh in a folder (`nodeGit` in the app, a fake in the tests). */
  git: ChangesGit
  /**
   * The session's pull request as a read here found it (the header's poll): main's `Session.pullRequestSeen`, which
   * settles a session whose pull request it saw open and now sees merged or closed.
   */
  pullRequestSeen?(sessionId: string, state: PullRequestState | null | undefined): void
  /**
   * The branch a status read found checked out ("<sha> (detached)" on a detached HEAD): main's
   * `Session.syncCheckedOut`, so a checkout made in the Terminal reaches the session's meta within one poll. A signal
   * only: the read may be older than another one of HEAD, so main reads HEAD again.
   */
  branchSeen?(sessionId: string, branch: string): void
  /** The session's pull request was merged from the header: main reads its state again (`Session.readPullRequest`). */
  pullRequestMerged?(sessionId: string): void
}

/** Main's side of `window.api.changes`. */
export function changesHandlers({ folder, git, pullRequestSeen, branchSeen, pullRequestMerged }: ChangesHandlersDeps): Handlers<ChangesCalls> {
  return {
    status(sessionId) {
      const { cwd, base } = folder(sessionId)
      return git.status(cwd, base).then((status) => {
        const branch = status?.branch ?? (status?.head ? `${status.head} (detached)` : undefined)
        if (branch && branchSeen) {
          try {
            branchSeen(sessionId, branch)
          } catch (err) {
            console.warn('Could not note the branch checked out:', err instanceof Error ? err.message : err)
          }
        }
        return status
      })
    },
    diff: (sessionId, file) => git.diff(folder(sessionId).cwd, file),
    async commit(sessionId, message, paths, andPush) {
      const { cwd } = folder(sessionId)
      await git.commit(cwd, message, paths)
      if (andPush) await git.push(cwd)
    },
    push: (sessionId) => git.push(folder(sessionId).cwd),
    async pullRequest(sessionId) {
      const info = await git.pullRequest(folder(sessionId).cwd)
      pullRequestSeen?.(sessionId, pullRequestStateOf(info))
      return info
    },
    createPullRequest(sessionId, draft) {
      const { cwd, base } = folder(sessionId)
      return git.createPullRequest(cwd, { base, draft })
    },
    async mergePullRequest(sessionId, method) {
      await git.mergePullRequest(folder(sessionId).cwd, method)
      pullRequestMerged?.(sessionId)
    },
    markReady: (sessionId) => git.markReady(folder(sessionId).cwd)
  }
}

import type { Handlers } from '../../../shared/ipc-contract'
import type { ChangesCalls } from '../shared'
import type { ChangesGit } from './ops'
import { pullRequestStateOf, type PullRequestState } from './pr'

/** Where a session works: its folder, and for a separate copy the branch it left (unpushed commits, the PR's base). */
export interface SessionFolder {
  cwd: string
  base?: string
  /** The branch the user chose to compare its changes with. */
  target?: string
}

/** What the IPC handlers need from the app. */
export interface ChangesHandlersDeps {
  /** The folder of a session (throws when it is gone). */
  folder(sessionId: string): SessionFolder
  /** Keeps the branch the session's changes are compared with (`Session.setTargetBranch`). */
  setTargetBranch(sessionId: string, branch: string): void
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
export function changesHandlers({ folder, setTargetBranch, git, pullRequestSeen, branchSeen, pullRequestMerged }: ChangesHandlersDeps): Handlers<ChangesCalls> {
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
    branchChanges(sessionId) {
      const { cwd, base, target } = folder(sessionId)
      return git.branchChanges(cwd, { base, target })
    },
    commitFiles: (sessionId, commit) => git.commitFiles(folder(sessionId).cwd, commit),
    branches: (sessionId) => git.branches(folder(sessionId).cwd),
    async setTargetBranch(sessionId, branch) {
      if (!(await git.branches(folder(sessionId).cwd)).includes(branch)) throw new Error(`There is no branch ${branch} in this repository.`)
      setTargetBranch(sessionId, branch)
    },
    diff(sessionId, file, range) {
      const { cwd } = folder(sessionId)
      // An untracked file is in no commit: its diff is the same whatever the changes start from.
      return range && file.status !== 'untracked' ? git.rangeDiff(cwd, file, range) : git.diff(cwd, file)
    },
    commit: (sessionId, message, paths) => git.commit(folder(sessionId).cwd, message, paths),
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

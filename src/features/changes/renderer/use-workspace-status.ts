import { useEffect, useMemo, useState } from 'react'
import type { GitStatus, PullRequestInfo } from '../shared'
import { changesClient } from './client'
import { keepSame, poll, singleFlight, type Of } from './lib'

const STATUS_EVERY = 3_000
const PR_EVERY = 45_000

const visible = () => document.visibilityState === 'visible'

/**
 * The session folder's git status (polled every few seconds while the window is visible) and its branch's pull request
 * (polled less often, and again whenever the branch or its pushed state changes). Each is one call at a time: a
 * refresh asked while one runs waits for it and runs once (`singleFlight`), and the next tick is counted from the
 * last call's end (`poll`), so a slow `git status` never stacks.
 */
export function useWorkspaceStatus(sessionId: string | null) {
  const [statusOf, setStatus] = useState<Of<GitStatus | null> | undefined>(undefined)
  const [prOf, setPr] = useState<Of<PullRequestInfo | null> | undefined>(undefined)

  const refresh = useMemo(
    () =>
      singleFlight(async () => {
        if (!sessionId) return
        await changesClient.status(sessionId).then(
          // The same object when nothing changed, so the session view does not re-render every few seconds.
          (next) => setStatus((prev) => keepSame(prev, sessionId, next)),
          // A failed call keeps the last known state (one failed poll does not make a repository look outside git,
          // which hides Changes from the launcher); with none yet, the folder counts as outside git.
          () => setStatus((prev) => (prev?.sessionId === sessionId ? prev : keepSame(prev, sessionId, null)))
        )
      }),
    [sessionId]
  )

  const refreshPr = useMemo(
    () =>
      singleFlight(async () => {
        if (!sessionId) return
        await changesClient.pullRequest(sessionId).then(
          (next) => setPr((prev) => keepSame(prev, sessionId, next)),
          () => {
            /* keep the last known state */
          }
        )
      }),
    [sessionId]
  )

  useEffect(() => poll(refresh, STATUS_EVERY, visible), [refresh])

  const status = statusOf?.sessionId === sessionId ? statusOf.value : undefined
  const pr = prOf?.sessionId === sessionId ? prOf.value : null
  const branch = status?.branch
  const upstream = status?.upstream
  const unpushed = status?.unpushed
  useEffect(() => {
    if (!branch) return
    return poll(refreshPr, PR_EVERY, visible)
  }, [branch, upstream, unpushed, refreshPr])

  return { status, pr, refresh, refreshPr }
}

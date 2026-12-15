import { useEffect, useMemo, useState } from 'react'
import type { BranchChanges, GitFile, GitStatus } from '../shared'
import { errorMessage } from '@/lib/errors'
import { ignore } from '@/lib/report'
import { changesClient } from './client'
import { afterFailedRead, keepSame, singleFlight, type Of } from './lib'

/**
 * What the session's branch changed, read when first shown and again when its git status (the same object while nothing
 * moves) or its target branch changes. The last one read stays meanwhile, and when a read fails; undefined until there is one.
 */
export function useBranchChanges(sessionId: string, status: GitStatus | null | undefined, target: string | undefined): BranchChanges | undefined {
  const [changes, setChanges] = useState<Of<BranchChanges> | undefined>(undefined)
  const read = useMemo(
    () =>
      singleFlight(() =>
        changesClient
          .branchChanges(sessionId)
          .then(
            (next) => setChanges((prev) => keepSame(prev, sessionId, next)),
            (err: unknown) => setChanges((prev) => afterFailedRead(prev, sessionId, errorMessage(err)))
          )
      ),
    [sessionId]
  )
  useEffect(() => {
    if (status) read().catch(ignore)
  }, [read, status, target])
  return changes?.sessionId === sessionId ? changes.value : undefined
}

/** One commit's files (they never change: each commit is read once), or why they cannot be read. */
export function useCommitFiles(sessionId: string, commit: string | null): { files?: GitFile[]; error?: string } {
  const [known, setKnown] = useState<Readonly<Record<string, { files?: GitFile[]; error?: string }>>>({})
  const missing = commit !== null && !known[commit]?.files
  useEffect(() => {
    if (!commit || !missing) return
    let cancelled = false
    const keep = (result: { files?: GitFile[]; error?: string }) => !cancelled && setKnown((k) => ({ ...k, [commit]: result }))
    changesClient.commitFiles(sessionId, commit).then(
      (files) => keep({ files }),
      (err: unknown) => keep({ error: errorMessage(err) })
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, commit, missing])
  return (commit && known[commit]) || {}
}

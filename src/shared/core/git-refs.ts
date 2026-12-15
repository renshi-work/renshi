/** A commit by its full id, not a branch: what a separate copy starts from when no branch was checked out. */
export const isCommitId = (ref: string): boolean => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(ref)

/** A branch by its name, a commit by its short id ("commit 1a2b3c4"). */
export const refLabel = (ref: string): string => (isCommitId(ref) ? `commit ${ref.slice(0, 7)}` : ref)

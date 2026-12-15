/** A session's separate copy (git worktree). Imports nothing, so features can read it without a cycle through `sessions.ts`. */
export interface Worktree {
  /** The branch Renshi created for the session (renamed after the first message, deleted with the session). */
  branch: string
  /** What is checked out in it now, when it is not `branch` (a checkout by the user or the agent): a branch or "<sha> (detached)". */
  checkedOut?: string
  /** What the branch was created from, e.g. "origin/main". */
  base: string
  /** The branch still has its generated name; it is renamed after the first message. */
  autoNamed?: boolean
}

/** The branch a separate copy is on now: what is checked out, else the branch it was created with. */
export const worktreeBranch = (worktree: Worktree): string => worktree.checkedOut ?? worktree.branch

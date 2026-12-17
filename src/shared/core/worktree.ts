/** A session's separate copy (git worktree). Imports nothing, so features can read it without a cycle through `sessions.ts`. */
export interface Worktree {
  /**
   * The branch the session started on: made by Renshi (renamed after the first message, deleted with the session when
   * Settings › Git says so), or an existing one when `existing`.
   */
  branch: string
  /** What is checked out in it now, when it is not `branch` (a checkout by the user or the agent): a branch or "<sha> (detached)". */
  checkedOut?: string
  /** What the branch was created from, e.g. "origin/main"; for an `existing` branch, the environment's base it goes back to. */
  base: string
  /** `branch` was there before the session (picked up, or made from a branch only on the remote): never deleted or renamed. */
  existing?: true
  /** `base` was picked by hand, not the environment's: it stays when the environment changes. */
  baseChosen?: true
  /** The branch still has its generated name; it is renamed after the first message. */
  autoNamed?: boolean
}

/** The branch a separate copy is on now: what is checked out, else the branch it was created with. */
export const worktreeBranch = (worktree: Worktree): string => worktree.checkedOut ?? worktree.branch

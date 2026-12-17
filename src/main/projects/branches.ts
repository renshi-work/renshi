import { realpathSync } from 'node:fs'
import type { BranchRow, BranchUse } from '../../shared/core/projects'
import { branchRefs, fetchOrigin, listWorktrees } from '../platform/git'
import { freshFetch } from './worktrees'

/** A session that works in a separate copy, as the branch list names it. */
export interface CopySession {
  id: string
  title: string
  cwd: string
}

const realPath = (p: string) => {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}

/**
 * A project's branches (local and on origin), each with where it is checked out: the project folder, a session's
 * copy, or another folder. Detached and bare worktrees hold no branch. Rejects with git's words.
 */
export async function branchList(root: string, sessions: CopySession[]): Promise<BranchRow[]> {
  const [refs, worktrees] = await Promise.all([branchRefs(root), listWorktrees(root)])
  const folder = realPath(root)
  const used = new Map<string, BranchUse>()
  for (const w of worktrees) {
    if (!w.branch || used.has(w.branch)) continue
    const session = w.path === folder ? undefined : sessions.find((s) => realPath(s.cwd) === w.path)
    used.set(w.branch, w.path === folder ? { kind: 'folder' } : session ? { kind: 'session', id: session.id, title: session.title } : { kind: 'worktree', path: w.path })
  }
  return refs.map((ref) => {
    const usedBy = used.get(ref.name)
    return usedBy ? { ...ref, usedBy } : ref
  })
}

/** Brings the project's remote branches up to date (`git fetch origin`), at most once a minute; whether the remote answered. */
export const refreshBranches = (root: string): Promise<boolean> => freshFetch(`${root}\n*`, () => fetchOrigin(root))

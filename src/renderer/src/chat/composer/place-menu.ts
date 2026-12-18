import type { BranchRow, BranchUse } from '../../../../shared/core/projects'
import type { CopyBranch, SessionMeta } from '../../../../shared/core/sessions'

/**
 * Where a session nothing was sent in will work, as the branch picker shows it: the project folder, or a separate
 * copy on a new branch (from `base`, else the default) or on an existing branch.
 */
export type PlaceChoice = { kind: 'folder' } | { kind: 'copy'; copy: CopyBranch }

/** The picker's steps: where, which kind of branch, then which branch (a new branch's base, or the branch to pick up). */
export type PlaceStep = 'where' | 'kind' | 'new' | 'existing'

/** A branch name as the lists show it. */
const label = (ref: string) => ref.replace(/^origin\//, '')

/** The choice in use: a draft's, else a blank session's (its copy as it was made). */
export function currentChoice(meta: Pick<SessionMeta, 'draft' | 'worktree'>): PlaceChoice {
  if (meta.draft) return meta.draft.separate ? { kind: 'copy', copy: meta.draft.copy ?? {} } : { kind: 'folder' }
  const worktree = meta.worktree
  if (!worktree) return { kind: 'folder' }
  if (worktree.existing) return { kind: 'copy', copy: { existing: worktree.branch } }
  return { kind: 'copy', copy: worktree.baseChosen ? { base: label(worktree.base) } : {} }
}

/** What the copy holds, in words: "New branch from main", or "Existing branch feature/x". `defaultBase`: the default's name, once known. */
export function copyLabel(copy: CopyBranch, defaultBase?: string): string {
  if ('existing' in copy) return `Existing branch ${copy.existing}`
  const base = copy.base ?? defaultBase
  return base ? `New branch from ${base}` : 'New branch'
}

/** The pill's words: "New branch from main", the picked branch's name, or "Project folder · acceptance-testing". */
export function placeLabel(choice: PlaceChoice, folderBranch?: string, defaultBase?: string): string {
  if (choice.kind === 'folder') return folderBranch ? `Project folder · ${folderBranch}` : 'Project folder'
  return 'existing' in choice.copy ? choice.copy.existing : copyLabel(choice.copy, defaultBase)
}

/** Where the menu opens: on step 1 with the project folder chosen, on step 2 with a separate copy. */
export const openingStep = (choice: PlaceChoice): PlaceStep => (choice.kind === 'folder' ? 'where' : 'kind')

/** The step a step's back row returns to. */
export const previousStep = (step: PlaceStep): PlaceStep => (step === 'new' || step === 'existing' ? 'kind' : 'where')

/** The branch lists of step 3: for a new branch every name once; to pick up, the free ones, those in use, those only on origin. */
export function branchGroups(rows: BranchRow[]): { names: string[]; free: BranchRow[]; inUse: BranchRow[]; remoteOnly: BranchRow[] } {
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name))
  return {
    names: [...new Set(sorted.map((r) => r.name))],
    free: sorted.filter((r) => r.local && !r.usedBy),
    inUse: sorted.filter((r) => r.usedBy),
    remoteOnly: sorted.filter((r) => !r.local && !r.usedBy)
  }
}

/** Where a branch in use is, at the right of its row: "Project folder", the session's title, or the folder's name. */
export function whereLabel(use: BranchUse): string {
  if (use.kind === 'folder') return 'Project folder'
  if (use.kind === 'session') return use.title
  return use.path.split(/[\\/]/).filter(Boolean).pop() ?? use.path
}

/** Why a branch in use cannot be picked up, shown on hover. */
export function useReason(use: BranchUse): string {
  if (use.kind === 'folder') return 'Your project folder is on this branch. To work on it there, choose Work in project folder.'
  if (use.kind === 'session') return `The session “${use.title}” is working on this branch. A branch can be open in only one place at a time.`
  return `This branch is open in another folder, ${use.path}. A branch can be open in only one place at a time.`
}

/** Two choices are the same: nothing to change. */
export function sameChoice(a: PlaceChoice, b: PlaceChoice): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'folder' || b.kind === 'folder') return true
  if ('existing' in a.copy || 'existing' in b.copy) return 'existing' in a.copy && 'existing' in b.copy && a.copy.existing === b.copy.existing
  return a.copy.base === b.copy.base
}

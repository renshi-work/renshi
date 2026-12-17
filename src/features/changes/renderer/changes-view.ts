import type { BranchChanges } from '../shared'
import { createStore, useStore } from '@/lib/store'

/** The changes the tab lists: the branch's since it left its target, the uncommitted ones, or one commit's. */
export type ChangesView = 'all' | 'uncommitted' | `commit:${string}`

export const commitView = (sha: string): ChangesView => `commit:${sha}`
/** The commit a view is of; null for the others. */
export const viewCommit = (view: ChangesView) => (view.startsWith('commit:') ? view.slice('commit:'.length) : null)

/**
 * The view to show. One the user picked stays until it has nothing left to show (Uncommitted always stays, empty or
 * not: what is left to commit); otherwise the uncommitted files while there are some, else all the changes. `changes` is undefined until first read; `unreadable`: git could not read the
 * picked commit's files.
 */
export function shownView(picked: ChangesView | undefined, uncommitted: number, changes: BranchChanges | undefined, unreadable = false): ChangesView {
  if (picked && hasContent(picked, uncommitted, changes, unreadable)) return picked
  return uncommitted ? 'uncommitted' : 'all'
}

function hasContent(view: ChangesView, uncommitted: number, changes: BranchChanges | undefined, unreadable: boolean): boolean {
  if (view === 'uncommitted') return true
  if (!changes) return true
  if (view === 'all') return changes.files.length > 0 || !!changes.error
  // One no longer listed (pushed, in the project folder) can still be read.
  const sha = viewCommit(view)
  return !unreadable || changes.commits.some((c) => c.sha === sha)
}

/**
 * Whether the whole tab says "No changes yet": a separate copy with no file and no commit. Where the branch's
 * start is not known for sure (the project folder, an old copy of a detached HEAD), or with a target the user chose, the list and its menu stay: another target may well have changes to show.
 */
export function nothingChanged(uncommitted: number, changes: BranchChanges | undefined, where: { startKnown: boolean; targetBranch?: string }): boolean {
  if (!where.startKnown || where.targetBranch) return false
  return !uncommitted && !!changes && !changes.error && !changes.files.length && !changes.commits.length
}

export interface PickedView {
  view: ChangesView
  /** A commit's subject, for when it is no longer among the branch's commits. */
  subject?: string
}

/** What the user picked, by session, until Renshi quits. */
const picks = createStore<Readonly<Record<string, PickedView | undefined>>>({})

/** Shows a view of a session's changes; undefined: back to the one `shownView` chooses. */
export const pickView = (sessionId: string, picked: PickedView | undefined) => picks.set((s) => (s[sessionId] === picked ? s : { ...s, [sessionId]: picked }))

/** Back to the view the tab opens on: for what leads to the uncommitted files, or with none to the commits to push. */
export const showLatestChanges = (sessionId: string) => pickView(sessionId, undefined)

export const usePickedView = (sessionId: string) => useStore(picks, (s) => s[sessionId])

/** How the files are listed: by path, or under their folders. One choice for every session. */
export type ChangesLayout = 'flat' | 'folders'

const LAYOUT_KEY = 'renshi:changes-layout'

const layouts = createStore<ChangesLayout>('flat', (store) => {
  try {
    if (localStorage.getItem(LAYOUT_KEY) === 'folders') store.set('folders')
  } catch {
    /* storage unavailable */
  }
})

export function setChangesLayout(layout: ChangesLayout) {
  layouts.set(layout)
  try {
    localStorage.setItem(LAYOUT_KEY, layout)
  } catch {
    /* storage unavailable */
  }
}

export const useChangesLayout = () => useStore(layouts, (layout) => layout)

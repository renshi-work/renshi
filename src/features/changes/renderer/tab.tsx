import { selectItem, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import type { GitStatus } from '../shared'
import { ChangesPanel } from './ChangesPanel'

/** What the Changes tab gets from the workspace besides every tab's context. */
export interface ChangesTabContext extends WorkspaceTabContext {
  /** The session folder's git status (polled by SessionView through `useWorkspaceStatus`). */
  status: GitStatus | null | undefined
  /** Something changed on the branch: look again. */
  onGitChanged: () => void
  /** Counts the requests to focus the commit message (Commit… under the message box). */
  commitFocus: number
}

function ChangesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<ChangesTabContext>) {
  return (
    <ChangesPanel
      sessionId={ctx.data.meta.id}
      status={ctx.status}
      targetBranch={ctx.data.meta.targetBranch}
      selected={selection.selected}
      onSelect={onSelect}
      commitFocus={ctx.commitFocus}
      projectFolder={!ctx.data.meta.worktree}
      startKnown={!!ctx.data.meta.worktree && ctx.data.meta.worktree.base !== 'HEAD'}
      onChanged={ctx.onGitChanged}
    />
  )
}

/** The Changes tab: the session's changes, a file's diff, and the commit box; not offered outside git. */
export const changesTab: WorkspaceTabEntry<ChangesTabContext, 'changes'> = {
  id: 'changes',
  offered: ({ git }) => git !== false,
  column: true,
  Panel: ChangesTab,
  select: selectItem
}

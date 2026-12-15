import { useMemo } from 'react'
import type { GitFileStatus, GitStatus } from '../../changes/shared'
import { showLatestChanges } from '../../changes/renderer'
import { selectItem, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { FileTree } from './FileTree'
import { FileViewer } from './FileViewer'

/** What the Files tab gets from the workspace besides every tab's context. */
export interface FilesTabContext extends WorkspaceTabContext {
  /** The session folder's git status (polled by SessionView): changed files get their letter. */
  status: GitStatus | null | undefined
}

function FilesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<FilesTabContext>) {
  const status = ctx.status
  const changes = useMemo(() => new Map<string, GitFileStatus>((status?.files ?? []).map((f) => [f.path, f.status])), [status])
  const selected = selection.selected
  return (
    <>
      <div className="flex w-64 shrink-0 flex-col border-r">
        <FileTree sessionId={ctx.data.meta.id} changes={changes} selected={selected} onSelect={onSelect} />
      </div>
      <FileViewer
        key={selected}
        sessionId={ctx.data.meta.id}
        path={selected}
        changed={!!selected && changes.has(selected)}
        onShowDiff={(path) => {
          // The diff is of its uncommitted changes, whatever the tab was left on.
          showLatestChanges(ctx.data.meta.id)
          ctx.reveal('changes', { id: path })
        }}
      />
    </>
  )
}

/** The Files tab: the session's folder as a tree, one file read-only beside it. */
export const filesTab: WorkspaceTabEntry<FilesTabContext, 'files'> = { id: 'files', Panel: FilesTab, select: selectItem }

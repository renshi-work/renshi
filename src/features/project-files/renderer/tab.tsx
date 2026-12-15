import { useMemo } from 'react'
import { ArrowLeftIcon, FileIcon } from 'lucide-react'
import type { GitFileStatus, GitStatus } from '../../changes/shared'
import { showLatestChanges } from '../../changes/renderer'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { ShowListButton, useFilesListHidden } from '@/workspace/list-tab'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { selectItem, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import type { FileStates } from './file-marks'
import { FileList } from './FileList'
import { FileViewer } from './FileViewer'

/** What the Files tab gets from the workspace besides every tab's context. */
export interface FilesTabContext extends WorkspaceTabContext {
  /** The session folder's git status (polled by SessionView): changed files get their letter. */
  status: GitStatus | null | undefined
}

/** Until Files edits and comments: nothing is unsaved, written or commented. */
const NO_FILES: ReadonlySet<string> = new Set()
const NO_COMMENTS: ReadonlyMap<string, number> = new Map()

function FilesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<FilesTabContext>) {
  const { status } = ctx
  const { meta } = ctx.data
  const states = useMemo(
    (): FileStates => ({
      changes: new Map<string, GitFileStatus>((status?.files ?? []).map((f) => [f.path, f.status])),
      unsaved: NO_FILES,
      writing: NO_FILES,
      comments: NO_COMMENTS
    }),
    [status]
  )
  const listHidden = useFilesListHidden()
  const selected = selection.selected
  const showDiff = (path: string) => {
    // The diff is of its uncommitted changes, whatever the tab was left on.
    showLatestChanges(meta.id)
    ctx.reveal('changes', { id: path })
  }
  return (
    <ListDetail
      items={selected ? [{ id: selected }] : []}
      selected={selected}
      onSelect={onSelect}
      listHidden={listHidden}
      placeholder={
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileIcon />
            </EmptyMedia>
            <EmptyTitle>No file selected</EmptyTitle>
          </EmptyHeader>
          {listHidden && (
            <EmptyContent>
              <ShowListButton list="files" named />
            </EmptyContent>
          )}
        </Empty>
      }
      renderList={({ stacked }) => (
        <FileList
          stacked={stacked}
          states={states}
          selected={selected}
          onSelect={onSelect}
          sessionId={meta.id}
          chatId={ctx.chat.id}
          cwd={meta.cwd}
          onShowDiff={showDiff}
        />
      )}
      renderDetail={({ id }, { onBack }) => (
        <FileViewer
          key={id}
          sessionId={meta.id}
          path={id}
          changed={states.changes.has(id)}
          onShowDiff={showDiff}
          leading={
            onBack ? (
              <Button variant="ghost" size="icon-sm" className="-ml-1" onClick={onBack} aria-label="Back to the list">
                <ArrowLeftIcon />
              </Button>
            ) : (
              listHidden && <ShowListButton list="files" />
            )
          }
        />
      )}
    />
  )
}

/** The Files tab: the session's folder as a tree, one file read-only beside it. */
export const filesTab: WorkspaceTabEntry<FilesTabContext, 'files'> = { id: 'files', Panel: FilesTab, select: selectItem }

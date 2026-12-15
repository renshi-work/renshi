import { useMemo, useState } from 'react'
import { FileIcon } from 'lucide-react'
import type { GitFileStatus, GitStatus } from '../../changes/shared'
import { showLatestChanges } from '../../changes/renderer'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { placeName } from '@/lib/sessions'
import { useProjects } from '@/hooks/use-projects'
import { useStore } from '@/lib/store'
import { useFileComments } from '@/store/sessions/hooks'
import { changeList, focusList, pathInFolder, ShowListButton, useFilesListHidden, workspaceOf } from '@/workspace/list-tab'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { selectItem, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { commentCounts, isFileRef } from '../shared'
import type { FileStates } from './file-marks'
import { FileList } from './FileList'
import { ProjectFilePage } from './ProjectFilePage'
import { sessionFiles } from './session-files'
import { askUnsaved } from './unsaved-question'

/** What the Files tab gets from the workspace besides every tab's context. */
export interface FilesTabContext extends WorkspaceTabContext {
  /** The session folder's git status (polled by SessionView): changed files get their letter. */
  status: GitStatus | null | undefined
}

/** The paths whose open file says so, as a set that only changes with them. */
function usePaths(sessionId: string, says: 'dirty' | 'writing'): ReadonlySet<string> {
  const key = useStore(sessionFiles(sessionId).store, (files) => [...files.values()].filter((file) => file[says]).map((file) => file.id).join('\n'))
  return useMemo(() => new Set(key ? key.split('\n') : []), [key])
}

function FilesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<FilesTabContext>) {
  const { status } = ctx
  const { meta, artifacts } = ctx.data
  const projects = useProjects()
  const unsaved = usePaths(meta.id, 'dirty')
  const writing = usePaths(meta.id, 'writing')
  const fileComments = useFileComments()
  const states = useMemo(
    (): FileStates => ({
      changes: new Map<string, GitFileStatus>((status?.files ?? []).map((f) => [f.path, f.status])),
      unsaved,
      writing,
      comments: new Map([...commentCounts(fileComments)].map(([path, count]) => [path, count.unresolved]))
    }),
    [status, unsaved, writing, fileComments]
  )
  const listHidden = useFilesListHidden()
  const selected = selection.selected
  const [shownFolder, setShownFolder] = useState<{ folder: string } | null>(null)
  /** A folder of the path: it opens in the tree, which shows. */
  const showFolder = (folder: string) => {
    changeList('files', 'show')
    setShownFolder({ folder })
  }
  const attachedRef = (path: string) => {
    const absolute = pathInFolder(meta.cwd, path)
    return artifacts.find((a) => isFileRef(a) && a.path === absolute && ctx.attached.includes(a.id))?.id
  }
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
          shownFolder={shownFolder}
          onSelect={onSelect}
          sessionId={meta.id}
          chatId={ctx.chat.id}
          cwd={meta.cwd}
          onShowDiff={showDiff}
        />
      )}
      renderDetail={({ id }, { onBack }) => (
        <ProjectFilePage
          key={id}
          sessionId={meta.id}
          chatId={ctx.chat.id}
          cwd={meta.cwd}
          project={placeName(meta.project, projects)}
          path={id}
          attachedRef={attachedRef(id)}
          comments={fileComments}
          changed={states.changes.has(id)}
          leading={!onBack && listHidden && <ShowListButton list="files" />}
          onBack={onBack}
          onOpen={onSelect}
          onOpenFolder={showFolder}
          onShowDiff={showDiff}
          onClose={() => {
            const workspace = workspaceOf()
            onSelect(null)
            focusList(workspace)
          }}
        />
      )}
    />
  )
}

/** The Files tab: the session's folder as a tree, one file open beside it. Its pill closes once its unsaved edits are saved or dropped. */
export const filesTab: WorkspaceTabEntry<FilesTabContext, 'files'> = {
  id: 'files',
  Panel: FilesTab,
  select: selectItem,
  mayClose: (sessionId) => askUnsaved([sessionId])
}

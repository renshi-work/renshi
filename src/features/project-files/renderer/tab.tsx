import { useEffect, useMemo, useState } from 'react'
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
import { type TabSelection, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { commentCounts, isFileRef } from '../shared'
import type { FileStates } from './file-marks'
import { FileList } from './FileList'
import { ProjectFilePage } from './ProjectFilePage'
import { askUnsaved, sessionFiles } from './session-files'
import { DeleteFileDialog } from './DeleteFileDialog'
import { useEntryActions } from './use-entry-actions'
import { useFolders } from './use-folders'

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

/** The folders asked for and shown already (`TabSelection.goTo`): the tab shown again does not go there again. */
const wentTo = new WeakSet<object>()

function FilesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<FilesTabContext>) {
  const { status } = ctx
  const { meta, artifacts } = ctx.data
  // The new session page shows the folder it starts from; it is written once the first message is sent (docs/adr/0009).
  const readOnly = !!meta.draft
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
  const folders = useFolders(meta.id, states.changes, selected, shownFolder)
  const actions = useEntryActions({ sessionId: meta.id, listed: folders.listed, selected, onSelect, open: folders.openAll })
  /** What changes the folder: nothing on a draft (`readOnly`). */
  const edit = readOnly
    ? undefined
    : {
        editing: actions.editing,
        draft: actions.draft,
        create: actions.create,
        rename: (path: string, folder: boolean) => void actions.rename(path, folder),
        remove: (path: string, folder: boolean) => void actions.remove(path, folder),
        paste: (folder: string, sources: string[]) => void actions.paste(folder, sources)
      }
  const editing = edit?.editing ?? null
  /** The tree is not on screen: hidden, or under the page in a narrow tab (`stacked`). */
  const covered = (stacked: boolean) => (stacked ? !!selected : listHidden)
  /** A folder of the path: it opens in the tree, which shows. */
  const showFolder = (folder: string) => {
    changeList('files', 'show')
    setShownFolder({ folder })
  }
  const { goTo } = selection
  useEffect(() => {
    if (!goTo || !('folder' in goTo) || wentTo.has(goTo)) return
    wentTo.add(goTo)
    // In a narrow tab the file covers the list.
    if (ctx.narrow) onSelect(null)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a request from outside, taken once
    showFolder(goTo.folder)
  }, [goTo, ctx.narrow, onSelect])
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
    <>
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
          folders={folders}
          selected={selected}
          shownFolder={shownFolder}
          // From ⋯ while the tree is not on screen, the name is typed in the header.
          editing={editing && !(editing.fromMenu && covered(stacked)) ? editing : null}
          draft={edit?.draft ?? null}
          focus={actions.focus}
          onSelect={onSelect}
          onRename={edit?.rename}
          onDelete={edit?.remove}
          onCreate={edit?.create}
          onCopy={(path) => void actions.copy(path)}
          onPaste={edit?.paste}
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
          goTo={goTo && 'line' in goTo && goTo.path === id ? goTo : undefined}
          attachedRef={attachedRef(id)}
          comments={fileComments}
          changed={states.changes.has(id)}
          leading={!onBack && listHidden && <ShowListButton list="files" />}
          onBack={onBack}
          onOpen={onSelect}
          onOpenFolder={showFolder}
          onShowDiff={showDiff}
          editing={editing?.fromMenu && editing.path === id && (onBack ? true : listHidden) ? editing.field : null}
          focusText={actions.fresh === id}
          onRename={edit && (() => void actions.rename(id, false, true))}
          onDelete={edit && (() => edit.remove(id, false))}
          readOnly={readOnly ? 'Read-only until the first message' : undefined}
          onClose={() => {
            const workspace = workspaceOf()
            onSelect(null)
            focusList(workspace)
          }}
        />
      )}
    />
    <DeleteFileDialog entry={actions.deleting} onDelete={(entry) => void actions.trash(entry)} onClose={() => actions.setDeleting(null)} />
    </>
  )
}

/** The Files tab: the session's folder as a tree, one file open beside it. Its pill closes once its unsaved edits are saved or dropped. */
export const filesTab: WorkspaceTabEntry<FilesTabContext, 'files'> = {
  id: 'files',
  Panel: FilesTab,
  select: ({ id, line, folder }): Partial<TabSelection> => (folder ? { goTo: { folder: id } } : { selected: id, ...(line && { goTo: { path: id, line } }) }),
  mayClose: (sessionId) => askUnsaved([sessionId])
}

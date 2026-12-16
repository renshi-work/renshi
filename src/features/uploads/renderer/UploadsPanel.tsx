import { useMemo, useRef, useState } from 'react'
import { FileUpIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { UPLOAD_PROBLEMS, uploadTitle, type Upload, type UploadRef } from '../shared'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { DeleteArtifactDialog } from '@/workspace/list-tab/DeleteArtifactDialog'
import { ItemFileStrip, ItemMarks, ItemStrip, ItemTree, ListLayoutMenu, ListSearch, type ListShape, openPathOf, ShowListButton, type TreeItem, useFolderListings, useItemSearch } from '@/workspace/list-tab'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { ARTIFACT_DRAG_TYPE, UPLOAD_PART_DRAG_TYPE } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { uploadsClient } from './client'
import { UploadIcon } from './UploadIcon'
import { UploadView } from './UploadView'
import { attachablesClient } from '@/lib/clients'


const listEntries = (sessionId: string, id: string) => uploadsClient.entries(sessionId, id)

/** A folder whose copy is there to list (one too large or unreadable copied nothing). */
const isFolder = (u: Upload) => u.source === 'folder' && !!u.file

/**
 * The Uploads tab: the files, folders and pasted texts the user gave the session's agents (paste,
 * drop, "Upload from computer…"), newest first, laid out like the Artifacts tab (`listLayout`): a
 * lone file on its own; the tree on the side (a folder unfolding its sub-folders and files in
 * place), which can be hidden; or the strip on top (one pill per upload, then the open folder's files). A folder, and
 * every folder inside it, opens like a file (what it holds). Every file and sub-folder of a folder
 * attaches to a message on its own (an UploadRef), from the header or by dragging its row.
 */
export function UploadsPanel({
  sessionId,
  chatId,
  uploads,
  attached,
  attachedRefs,
  sent,
  selected,
  onSelect,
  openRequest,
  shape,
  narrow
}: {
  sessionId: string
  /** The chat whose next message attachments go to. */
  chatId: ChatId
  uploads: Upload[]
  /** Ids going out with the next message. */
  attached: string[]
  /** The files and folders of folder uploads going out with the next message. */
  attachedRefs: UploadRef[]
  /** Ids already sent with a message. */
  sent: Set<string>
  selected: string | null
  onSelect: (id: string | null) => void
  /** A file of a folder upload to open (an attachment was clicked); a new object per request. */
  openRequest: { id: string; file: string } | null
  /** From `listLayout` (WorkspacePanel knows the width). */
  shape: ListShape
  /** Under 500 px: the strip, without its layout menu. */
  narrow: boolean
}) {
  const [deleting, setDeleting] = useState<Upload | null>(null)
  const [error, setError] = useState('')
  const run = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const sorted = useMemo(() => [...uploads].reverse(), [uploads])
  const items = useMemo(
    (): TreeItem[] =>
      sorted.map((u) => ({ id: u.id, title: uploadTitle(u), folder: isFolder(u), icon: (className: string) => <UploadIcon upload={u} className={className} /> })),
    [sorted]
  )
  // A copy never changes: each folder is listed once.
  const folders = useMemo(() => uploads.filter(isFolder).map((u) => ({ id: u.id, version: u.createdAt })), [uploads])
  const listingOf = useFolderListings(sessionId, folders, listEntries)
  // The list's search: kept here, so the side and the stacked list (two React trees) share it.
  const [query, setQuery] = useState('')
  const found = useItemSearch(query, items, listingOf, 'No uploads found')
  const rail = useRef<HTMLDivElement>(null)
  // What is open in each folder ("" = the folder itself), kept across layouts and uploads.
  const [openPaths, setOpenPaths] = useState<Record<string, string>>({})
  const [handledRequest, setHandledRequest] = useState(openRequest)
  if (openRequest !== handledRequest) {
    setHandledRequest(openRequest)
    if (openRequest) setOpenPaths({ ...openPaths, [openRequest.id]: openRequest.file })
  }
  const root = useRef<HTMLDivElement>(null)

  const current = sorted.find((u) => u.id === selected) ?? sorted[0]
  if (!current) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileUpIcon />
          </EmptyMedia>
          <EmptyTitle>No uploads yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }

  const byId = (id: string) => sorted.find((u) => u.id === id)
  /** What a folder shows: what was picked if it is still there, else `defaultFile` ("" = the folder itself). */
  const openOf = (id: string): string | null => {
    const u = byId(id)
    return u && isFolder(u) ? openPathOf(listingOf(id).entries, openPaths[id]) : null
  }
  const open = (id: string, path: string) => {
    setOpenPaths((paths) => ({ ...paths, [id]: path }))
    onSelect(id)
  }
  const refFor = (id: string, file: string) => attachedRefs.find((r) => r.uploadId === id && r.file === file)
  const marks = (id: string, path = '') => {
    if (path) return <ItemMarks attached={!!refFor(id, path)} />
    const problem = byId(id)?.problem
    return (
      <>
        {problem && <span className="shrink-0 text-xs font-normal text-destructive">{UPLOAD_PROBLEMS[problem]}</span>}
        <ItemMarks attached={attached.includes(id)} />
      </>
    )
  }
  // The upload drags as itself; a file or folder inside a folder as a part of it.
  const drag = (id: string, path = '') =>
    path ? { type: UPLOAD_PART_DRAG_TYPE, data: JSON.stringify({ id, file: path }) } : { type: ARTIFACT_DRAG_TYPE, data: id }
  const focusRow = (selector: string) => root.current?.querySelector<HTMLElement>(`${selector} [tabindex="0"]`)?.focus()

  const view = (u: Upload, onBack?: () => void) => {
    const path = openOf(u.id)
    return (
      <UploadView
        key={u.id}
        sessionId={sessionId}
        chatId={chatId}
        upload={u}
        open={path}
        listing={isFolder(u) ? listingOf(u.id) : undefined}
        attached={attached.includes(u.id)}
        fileRef={path ? refFor(u.id, path) : undefined}
        sent={sent.has(u.id)}
        onBack={onBack}
        inStrip={shape === 'strip'}
        leading={shape === 'hidden' && <ShowListButton list="items" />}
        onOpen={(file) => open(u.id, file)}
        onDelete={() => setDeleting(u)}
      />
    )
  }
  const errorLine = error && <p className="border-b px-3 py-2 text-xs wrap-break-word text-destructive">{error}</p>

  let content
  if (shape === 'strip') {
    content = (
      <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ItemStrip
          label="Uploads"
          items={items}
          selected={current.id}
          marks={marks}
          drag={drag}
          onSelect={onSelect}
          onDown={() => focusRow('[data-item-files]')}
          trailing={!narrow && <ListLayoutMenu list="items" />}
          last={!isFolder(current)}
        />
        {isFolder(current) && (
          <ItemFileStrip
            title={uploadTitle(current)}
            listing={listingOf(current.id)}
            open={openOf(current.id)}
            onOpen={(path) => open(current.id, path)}
            onUp={() => focusRow('[data-item-strip]')}
          />
        )}
        {errorLine}
        {view(current)}
      </div>
    )
  } else if (shape === 'tree' || shape === 'hidden') {
    content = (
      <ListDetail
        items={sorted}
        // The raw pick, not `current`: a stacked list's Back clears it to show the list again.
        selected={selected}
        onSelect={onSelect}
        error={error}
        listHidden={shape === 'hidden'}
        header={
          <div ref={rail} className="flex shrink-0 items-center gap-0.5 pt-2 pr-1.5 pb-1 pl-2">
            <ListSearch
              value={query}
              onChange={setQuery}
              placeholder="Search uploads"
              onDown={() => rail.current?.parentElement?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus()}
              onEnter={() => {
                const hit = found?.hits[0]
                if (hit) open(hit.id, hit.path ?? '')
              }}
            />
            <ListLayoutMenu list="items" />
          </div>
        }
        renderList={() => (
          <ItemTree
            label="Uploads"
            items={items}
            selected={current.id}
            openOf={openOf}
            listingOf={listingOf}
            marks={marks}
            drag={drag}
            onSelect={onSelect}
            onOpen={open}
            found={found}
          />
        )}
        renderDetail={(u, { onBack }) => view(u, onBack)}
      />
    )
  } else {
    content = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {errorLine}
        {view(current)}
      </div>
    )
  }

  return (
    <>
      {content}
      <DeleteArtifactDialog
        artifact={deleting}
        noun="file"
        onClose={() => setDeleting(null)}
        onDelete={(a) => {
          setDeleting(null)
          if (a.id === current.id) onSelect(null)
          run(attachablesClient.delete(sessionId, a.id))
        }}
      />
    </>
  )
}

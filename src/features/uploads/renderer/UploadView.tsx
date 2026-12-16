import { useState, type ReactNode } from 'react'
import { CopyIcon, DownloadIcon, ExternalLinkIcon, FolderOpenIcon, Trash2Icon } from 'lucide-react'
import { formatSize, isOpenableFile } from '../../../features/files/shared'
import type { ChatId } from '../../../shared/core/ids'
import { UPLOAD_PROBLEMS, uploadTitle, type Upload, type UploadRef } from '../shared'
import { Spinner } from '@renshi/design/components/spinner'
import { CopyField } from '@/components/CopyField'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { FileHeader, type PageHeaderProps } from '../../../features/files/renderer'
import { FolderSummary } from '@/workspace/list-tab/FolderSummary'
import { NoPreview } from '@/components/NoPreview'
import { PageDetails } from '@/workspace/list-tab/PageDetails'
import { baseName, entryAt, type FolderListing, folderStats, pathInFolder } from '@/workspace/list-tab'
import { attachableTime } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { uploadsClient } from './client'
import { fileType, uploadType } from './lib'
import { UploadFilePage } from './UploadFilePage'
import { attachablesClient } from '@/lib/clients'

/**
 * One upload in full: a file on the page every tab shares (read-only, no comments), or why it was not sent; its type,
 * size and pixels, and where it is, under "Technical details" at the bottom. A folder shows what is open in it (`open`,
 * picked in the tree or the strip): the folder itself (what it holds, what was not copied), a folder inside it or a file,
 * the header's path saying where it is. Its actions act on what it names (Attach, Open, Download…, Copy path, Show in
 * Finder); Delete always removes the whole upload, and says "Delete folder" when something inside it is open.
 */
export function UploadView({
  sessionId,
  chatId,
  upload,
  open = null,
  listing,
  attached,
  fileRef,
  sent,
  onBack,
  inStrip,
  leading,
  onOpen,
  onDelete
}: {
  sessionId: string
  /** The chat whose next message attachments go to. */
  chatId: ChatId
  upload: Upload
  /** What a folder shows: a file or folder inside it ("/"-separated), "" or null for the folder itself. */
  open?: string | null
  /** A folder's files. */
  listing?: FolderListing
  /** The upload goes out with the next message. */
  attached: boolean
  /** The chip taking the open file or folder inside a folder to the next message, when it is attached. */
  fileRef?: UploadRef
  sent: boolean
  /** Set when the list is hidden behind this view (narrow workspace). */
  onBack?: () => void
  /** Under the strip, which shows the folders: the path is the name alone. */
  inStrip?: boolean
  /** Before the path: "Show the list" while it is hidden. */
  leading?: ReactNode
  /** Opens another file of the folder (the path's menus). */
  onOpen: (path: string) => void
  onDelete: () => void
}) {
  const [error, setError] = useState('')
  const run = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const image = upload.image
  const folder = upload.source === 'folder'
  const copied = !upload.problem && !!upload.file
  // What the header's actions act on: a file or folder inside the folder, else the upload itself.
  const target = folder && open ? open : undefined
  const entry = entryAt(listing?.entries, target)
  // Unknown until the folder is listed: neither a file's actions nor a folder's yet.
  const isFile = target ? entry?.type === 'file' : !folder
  const inner = entry?.type === 'dir' && listing?.entries ? folderStats(listing.entries, entry.path) : undefined
  const openable = copied && isFile && isOpenableFile(target ?? upload.file ?? '')
  const openFile = () => run(uploadsClient.open(sessionId, upload.id, target))
  const reveal = () => run(uploadsClient.reveal(sessionId, upload.id, target))

  const above = target ? target.split('/').slice(0, -1) : []
  const filesIn = (dir: string) =>
    (listing?.entries ?? [])
      .filter((e) => e.path === (dir ? `${dir}/` : '') + baseName(e.path))
      .map((e) => ({ label: baseName(e.path), folder: e.type === 'dir', current: e.path === target, onSelect: () => onOpen(e.path) }))
  const header: PageHeaderProps = {
    path: !target
      ? [{ label: uploadTitle(upload) }]
      : [
          ...(inStrip ? [] : [{ label: uploadTitle(upload), files: filesIn('') }, ...above.map((name, i) => ({ label: name, files: filesIn(above.slice(0, i + 1).join('/')) }))]),
          { label: baseName(target) }
        ],
    leading,
    onBack,
    attached: target ? !!fileRef : attached,
    onAttach: () =>
      target
        ? run(fileRef ? attachablesClient.attach(chatId, fileRef.id, false) : uploadsClient.attachPart(chatId, upload.id, target))
        : run(attachablesClient.attach(chatId, upload.id, !attached)),
    menu: [
      [{ icon: CopyIcon, label: 'Copy path', onSelect: () => run(navigator.clipboard.writeText(target ? pathInFolder(upload.path, target) : upload.path)) }],
      [
        ...(openable ? [{ icon: ExternalLinkIcon, label: 'Open in default app', onSelect: openFile }] : []),
        ...(copied && isFile ? [{ icon: DownloadIcon, label: 'Download…', onSelect: () => run(uploadsClient.save(sessionId, upload.id, target)) }] : []),
        { icon: FolderOpenIcon, label: SHOW_IN_FOLDER, onSelect: reveal }
      ],
      [{ icon: Trash2Icon, label: target ? 'Delete folder' : 'Delete', destructive: true, onSelect: onDelete }]
    ]
  }
  const details = (
    <PageDetails>
      {target ? (
        <>
          <DetailFacts
            rows={[
              ['Type', entry && (inner ? 'Folder' : fileType(target))],
              ['Files', inner && inner.files.toLocaleString()],
              ['Size', entry && formatSize(inner ? inner.size : entry.size)]
            ]}
          />
          {upload.from && <CopyField label="Copied from" value={pathInFolder(upload.from, target)} />}
          <CopyField label="Saved to" value={pathInFolder(upload.path, target)} />
        </>
      ) : (
        <>
          <DetailFacts
            rows={[
              ['Type', upload.mimeType || uploadType(upload)],
              ['Files', folder && upload.files !== undefined && upload.files.toLocaleString()],
              ['Size', formatSize(upload.size)],
              ['Pixels', image && `${image.width} × ${image.height}`],
              ['Original', image?.resizedFrom && `${image.resizedFrom.width} × ${image.resizedFrom.height}, ${formatSize(image.resizedFrom.size)}`],
              ['Lines', upload.source === 'text' && String(upload.lines ?? 0)],
              ['Not copied', !!upload.leftOut?.length && upload.leftOut.join(', ')],
              ['Added', `${attachableTime(upload)}${sent ? ', sent with a message' : ''}`]
            ]}
          />
          {upload.from && <CopyField label="Copied from" value={upload.from} />}
          <CopyField label="Saved to" value={upload.path} />
        </>
      )}
    </PageDetails>
  )

  if (copied && isFile) {
    return <UploadFilePage key={target ?? ''} sessionId={sessionId} upload={upload} file={target} header={header} elsewhere={{ ...(openable && { inDefaultApp: openFile }), reveal }} error={error} footer={details} />
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <FileHeader {...header} />
      {error && <p className="px-4 py-2 text-xs wrap-break-word text-destructive">{error}</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        {upload.problem ? (
          <NoPreview file={upload.name} folder={folder} reason={`Not sent: ${UPLOAD_PROBLEMS[upload.problem]}.`} />
        ) : listing?.error ? (
          <p className="text-xs text-destructive">{listing.error}</p>
        ) : !listing?.entries ? (
          <Spinner className="m-auto" />
        ) : (
          // As tall as it needs, not the pane's height.
          <div>
            <FolderSummary name={target ? baseName(target) : uploadTitle(upload)} entries={listing.entries} dir={target}>
              {!target && !!upload.leftOut?.length && <p className="line-clamp-3 text-xs text-muted-foreground">Not copied: {upload.leftOut.join(', ')}</p>}
            </FolderSummary>
          </div>
        )}
      </div>
      {details}
    </div>
  )
}

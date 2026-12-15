import { useState, type ReactNode } from 'react'
import { CopyIcon, DownloadIcon, ExternalLinkIcon, FolderIcon, TextCursorInputIcon } from 'lucide-react'
import { fileExtension, formatSize, OPENABLE_EXTENSIONS } from '../../../features/files/shared'
import type { ChatId } from '../../../shared/core/ids'
import { UPLOAD_PROBLEMS, uploadTitle, type Upload, type UploadRef } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { CopyField } from '@/components/CopyField'
import { DetailBody } from '@/workspace/list-tab/DetailBody'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { DetailHeader, type DetailMenuItem } from '@/workspace/list-tab/DetailHeader'
import { FilePreview } from '../../../features/files/renderer'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { FolderSummary } from '@/workspace/list-tab/FolderSummary'
import { NoPreview } from '@/components/NoPreview'
import { TechnicalDetails } from '@/workspace/list-tab/TechnicalDetails'
import { baseName, entryAt, folderCounts, type FolderListing, folderStats, pathInFolder } from '@/workspace/list-tab'
import { attachableTime } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { uploadsClient } from './client'
import { fileType, uploadFacts, uploadType } from './lib'
import { UploadIcon } from './UploadIcon'
import { attachablesClient } from '@/lib/clients'


/**
 * One upload in full, on the page the list tabs share (DetailHeader, DetailBody): its preview (or
 * why it was not sent), then its type, size and pixels, and where it is under "Technical details".
 * A folder shows what is open in it (`open`, picked in the tree or the strip): the folder itself
 * (what it holds, what was not copied), a folder inside it (what that holds) or a file (its
 * preview), the header titled by that name (the tree or the strip shows where it is); beside the
 * tree, which names it already, the header has no title, only the facts and actions. The header's
 * actions act on what it names (Attach, Open, Download…, Copy path, Show in Finder); Delete always
 * removes the whole upload, and says "Delete folder" when something inside it is open.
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
  inTree,
  showList,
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
  /** Shown beside the tree, which names it (and its problem) already: no title, icon or problem badge. */
  inTree?: boolean
  /** The list is hidden: the button that brings it back, in place of the icon. */
  showList?: ReactNode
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
  const targetName = target ?? upload.file ?? ''
  const openable = copied && isFile && OPENABLE_EXTENSIONS.has(fileExtension(targetName))

  const menu: DetailMenuItem[] = [
    ...(copied && isFile ? [{ icon: DownloadIcon, label: 'Download…', onSelect: () => run(uploadsClient.save(sessionId, upload.id, target)) }] : []),
    { icon: CopyIcon, label: 'Copy path', onSelect: () => run(navigator.clipboard.writeText(target ? pathInFolder(upload.path, target) : upload.path)) },
    ...(upload.source === 'text' && upload.file
      ? [
          {
            icon: TextCursorInputIcon,
            label: 'Copy text',
            onSelect: () => run(uploadsClient.text(sessionId, upload.id).then((c) => (c.kind === 'text' ? navigator.clipboard.writeText(c.text) : undefined)))
          }
        ]
      : [])
  ]
  // A file or folder inside shows its own size (nothing until the folder is listed), never the folder's.
  const facts = target ? (inner ? [folderCounts(inner), formatSize(inner.size)] : entry ? [formatSize(entry.size)] : []) : uploadFacts(upload)
  const iconClass = 'size-4 shrink-0 text-muted-foreground'

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <DetailHeader
        onBack={onBack}
        icon={
          showList ||
          (!target ? (
            <UploadIcon upload={upload} className={iconClass} />
          ) : entry?.type === 'dir' ? (
            <FolderIcon className={iconClass} />
          ) : (
            <FileTypeIcon file={target} className={iconClass} />
          ))
        }
        title={target ? baseName(target) : uploadTitle(upload)}
        titleHidden={inTree}
        borderless
        badges={!inTree && upload.problem && <Badge variant="destructive">{UPLOAD_PROBLEMS[upload.problem]}</Badge>}
        // The folder went out, not necessarily what is open in it.
        sent={sent && !target}
        facts={[...facts, attachableTime(upload)].join(' · ')}
        actions={
          openable && (
            <Button variant="outline" size="sm" onClick={() => run(uploadsClient.open(sessionId, upload.id, target))}>
              <ExternalLinkIcon data-icon="inline-start" />
              Open
            </Button>
          )
        }
        attached={target ? !!fileRef : attached}
        onAttach={() =>
          target
            ? run(fileRef ? attachablesClient.attach(chatId, fileRef.id, false) : uploadsClient.attachPart(chatId, upload.id, target))
            : run(attachablesClient.attach(chatId, upload.id, !attached))
        }
        menu={menu}
        onReveal={() => run(uploadsClient.reveal(sessionId, upload.id, target))}
        onDelete={onDelete}
        deleteLabel={target ? 'Delete folder' : 'Delete'}
      />
      <DetailBody error={error}>
        {upload.problem ? (
          <NoPreview file={upload.name} folder={folder} reason={`Not sent: ${UPLOAD_PROBLEMS[upload.problem]}.`} />
        ) : folder ? (
          <FolderBody sessionId={sessionId} upload={upload} open={target} listing={listing} />
        ) : upload.file ? (
          <FilePreview
            sessionId={sessionId}
            artifactId={upload.id}
            file={upload.file}
            mimeType={upload.mimeType}
            loadText={() => uploadsClient.text(sessionId, upload.id)}
          />
        ) : null}
        <TechnicalDetails>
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
                  ['Not copied', !!upload.leftOut?.length && upload.leftOut.join(', ')]
                ]}
              />
              {upload.from && <CopyField label="Copied from" value={upload.from} />}
              <CopyField label="Saved to" value={upload.path} />
            </>
          )}
        </TechnicalDetails>
      </DetailBody>
    </div>
  )
}

/** What is open in a folder: the folder itself or a folder inside it (what it holds), a file (its preview); or why there is nothing (still listing, unreadable). */
function FolderBody({ sessionId, upload, open, listing }: { sessionId: string; upload: Upload; open?: string; listing?: FolderListing }) {
  if (listing?.error) return <p className="text-xs text-destructive">{listing.error}</p>
  if (!listing?.entries) return <Spinner className="m-auto" />
  const entry = entryAt(listing.entries, open)
  if (!open || !entry || !upload.file) {
    return (
      <FolderSummary name={uploadTitle(upload)} entries={listing.entries}>
        {!!upload.leftOut?.length && <p className="line-clamp-3 text-xs text-muted-foreground">Not copied: {upload.leftOut.join(', ')}</p>}
      </FolderSummary>
    )
  }
  if (entry.type === 'dir') return <FolderSummary name={baseName(entry.path)} entries={listing.entries} dir={entry.path} />
  return (
    <FilePreview
      key={open}
      sessionId={sessionId}
      artifactId={upload.id}
      file={`${upload.file}/${open}`}
      mimeType=""
      loadText={() => uploadsClient.text(sessionId, upload.id, open)}
    />
  )
}

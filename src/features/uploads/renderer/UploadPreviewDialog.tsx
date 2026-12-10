import { useState } from 'react'
import { DownloadIcon, ExternalLinkIcon, FolderOpenIcon, TextCursorInputIcon } from 'lucide-react'
import { fileExtension, OPENABLE_EXTENSIONS } from '../../../features/files/shared'
import { UPLOAD_PROBLEMS, uploadTitle, type Upload } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { FilePreview } from '../../../features/files/renderer'
import { NoPreview } from '@/components/NoPreview'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { errorMessage } from '@/lib/errors'
import { uploadsClient } from './client'
import { uploadFacts } from './lib'

/**
 * What clicking an upload's chip opens (a folder already sent opens in the Uploads tab instead): a dialog with its preview (an image, which opens full size
 * on click, PDF, CSV as a table, text and code), or "No preview" for the other types, with Show in
 * the file manager, Open (documents only, never programs) and Download (a copy saved where the
 * user picks). A pasted text in the composer also gets "Insert as text".
 */
export function UploadPreviewDialog({
  sessionId,
  upload,
  onClose,
  onInsertText
}: {
  sessionId: string
  /** The upload shown; null when closed. */
  upload: Upload | null
  onClose: () => void
  onInsertText?: (upload: Upload) => void
}) {
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const act = (action: Promise<unknown>) => {
    setError('')
    setSaved('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const download = (upload: Upload) => act(uploadsClient.save(sessionId, upload.id).then((path) => path && setSaved(path)))
  const file = upload?.file
  const openable = !!file && OPENABLE_EXTENSIONS.has(fileExtension(file))
  const reveal = !!upload?.file
  const folder = upload?.source === 'folder'

  return (
    <Dialog
      open={!!upload}
      onOpenChange={(open) => {
        if (open) return
        setError('')
        setSaved('')
        onClose()
      }}
    >
      <DialogContent className="flex max-h-11/12 flex-col gap-3 sm:max-w-4xl">
        {upload && (
          <>
            <DialogHeader className="pr-8">
              <DialogTitle className="truncate">{uploadTitle(upload)}</DialogTitle>
              <DialogDescription className="truncate">{uploadFacts(upload).join(' · ')}</DialogDescription>
            </DialogHeader>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto">
              {upload.problem ? (
                <NoPreview file={upload.name} folder={folder} reason={`Not sent: ${UPLOAD_PROBLEMS[upload.problem]}.`} />
              ) : folder ? (
                <NoPreview folder reason="Its files show in the Uploads tab once it is sent." />
              ) : file ? (
                <FilePreview
                  sessionId={sessionId}
                  artifactId={upload.id}
                  file={file}
                  mimeType={upload.mimeType}
                  loadText={() => uploadsClient.text(sessionId, upload.id)}
                />
              ) : (
                <NoPreview />
              )}
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            {saved && !error && <p className="truncate text-xs text-muted-foreground">Saved to {saved}</p>}
            <DialogFooter>
              {reveal && (
                <Button variant="outline" size="sm" onClick={() => act(uploadsClient.reveal(sessionId, upload.id))}>
                  <FolderOpenIcon data-icon="inline-start" />
                  {SHOW_IN_FOLDER}
                </Button>
              )}
              {openable && upload.source === 'file' && (
                <Button variant="outline" size="sm" onClick={() => act(uploadsClient.open(sessionId, upload.id))}>
                  <ExternalLinkIcon data-icon="inline-start" />
                  Open
                </Button>
              )}
              {file && !upload.problem && !folder && (
                <Button variant="outline" size="sm" onClick={() => download(upload)}>
                  <DownloadIcon data-icon="inline-start" />
                  Download…
                </Button>
              )}
              {onInsertText && upload.source === 'text' && (
                <Button size="sm" onClick={() => onInsertText(upload)}>
                  <TextCursorInputIcon data-icon="inline-start" />
                  Insert as text
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

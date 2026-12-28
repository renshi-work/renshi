import { useCallback, useState } from 'react'
import { CircleAlertIcon, CopyIcon, ExternalLinkIcon, FolderOpenIcon, Trash2Icon, XIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { formatSize } from '../../files/shared'
import { downloadName, isOpenableDownload, type Download } from '../shared'
import { FileHeader, FilePage, documentMediaSrc, keptOpenFiles, type PageHeaderProps } from '../../files/renderer'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { ArtifactLightbox } from '@/components/ArtifactLightbox'
import { CopyField } from '@/components/CopyField'
import { DetailBody } from '@/workspace/list-tab/DetailBody'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { PageLink } from '@/components/PageLink'
import { PageDetails } from '@/workspace/list-tab/PageDetails'
import { artifactFileUrl } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { downloadsClient } from './client'
import { DownloadProgress } from './DownloadProgress'
import { attachablesClient } from '@/lib/clients'

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })

/** A finished download never changes: one version. */
const downloadFiles = (sessionId: string) =>
  keptOpenFiles(`downloads:${sessionId}`, () => ({ saving: 'never', read: async (id) => ({ ...(await downloadsClient.text(sessionId, id)), version: 'saved' }) }))

/**
 * One download in full: the file itself once it finished, on the page every tab shares (read-only, no comments), else its
 * progress or what went wrong under the same header; where it came from and where it is under "Technical details".
 */
export function DownloadView({
  sessionId,
  chatId,
  download,
  attached,
  sent,
  onBack,
  onDelete
}: {
  sessionId: string
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId
  download: Download
  attached: boolean
  sent: boolean
  /** Set when the list is hidden behind this view (narrow workspace). */
  onBack?: () => void
  onDelete: () => void
}) {
  const [error, setError] = useState('')
  const [lightbox, setLightbox] = useState<number | null>(null)
  const run = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const path = `${download.dir}/${download.file}`
  const name = downloadName(download)
  const done = download.state === 'completed'
  const openable = isOpenableDownload(download)
  const openFile = () => run(downloadsClient.open(sessionId, download.id))
  const reveal = () => run(attachablesClient.reveal(sessionId, download.id))
  const media = useCallback((src: string) => documentMediaSrc(download.file, src, (at) => artifactFileUrl(sessionId, download.id, at)), [sessionId, download.id, download.file])

  const header: PageHeaderProps = {
    path: [{ label: name }],
    onBack,
    attached,
    onAttach: () => run(attachablesClient.attach(chatId, download.id, !attached)),
    menu: [
      done ? [{ icon: CopyIcon, label: 'Copy path', onSelect: () => run(navigator.clipboard.writeText(path)) }] : [],
      [...(openable ? [{ icon: ExternalLinkIcon, label: 'Open in default app', onSelect: openFile }] : []), { icon: FolderOpenIcon, label: SHOW_IN_FOLDER, onSelect: reveal }],
      // A download still coming in is cancelled, not deleted.
      [{ icon: Trash2Icon, label: 'Delete', destructive: true, disabled: download.state === 'progressing', onSelect: onDelete }]
    ]
  }
  const details = (
    <PageDetails>
      <DetailFacts
        rows={[
          ['From page', <PageLink key="page" url={download.page.url} />],
          ['File URL', <span key="url" className="break-all">{download.url}</span>],
          ['Type', download.mimeType],
          ['Size', done && formatSize(download.receivedBytes)],
          ['Downloaded by', download.byAgent ? 'The agent' : 'You'],
          ['Started', dateTime.format(download.createdAt)],
          ['Finished', download.finishedAt && dateTime.format(download.finishedAt)],
          ['Sent', sent && 'With a message']
        ]}
      />
      {done && <CopyField label="Saved to" value={path} />}
    </PageDetails>
  )

  if (done) {
    return (
      <>
        <FilePage
          files={downloadFiles(sessionId)}
          id={download.id}
          path={name}
          mimeType={download.mimeType}
          header={header}
          mediaUrl={artifactFileUrl(sessionId, download.id, download.file)}
          onOpenImage={() => setLightbox(0)}
          documentMedia={media}
          elsewhere={{ ...(openable && { inDefaultApp: openFile }), reveal }}
          error={error}
          footer={details}
        />
        <ArtifactLightbox sessionId={sessionId} artifactId={download.id} images={[{ file: download.file, title: name }]} index={lightbox} onIndexChange={setLightbox} />
      </>
    )
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <FileHeader {...header} />
      <DetailBody error={error}>
        {download.state === 'progressing' && (
          <div className="flex items-end gap-3 px-1.5">
            <div className="min-w-0 flex-1">
              <DownloadProgress download={download} label={`Downloading ${name}`} />
            </div>
            <Button variant="outline" size="sm" onClick={() => run(downloadsClient.cancel(sessionId, download.id))}>
              <XIcon data-icon="inline-start" />
              Cancel
            </Button>
          </div>
        )}
        {download.state === 'interrupted' && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>The download failed</AlertTitle>
            {download.error && <AlertDescription>{download.error}</AlertDescription>}
          </Alert>
        )}
        {download.state === 'cancelled' && (
          <Alert>
            <XIcon />
            <AlertTitle>Cancelled before it finished</AlertTitle>
          </Alert>
        )}
      </DetailBody>
      {details}
    </div>
  )
}

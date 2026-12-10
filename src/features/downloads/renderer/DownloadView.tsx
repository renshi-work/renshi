import { useState } from 'react'
import { CircleAlertIcon, CopyIcon, ExternalLinkIcon, XIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { formatSize } from '../../files/shared'
import { downloadName, isOpenableDownload, type Download } from '../shared'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { CopyField } from '@/components/CopyField'
import { DetailBody } from '@/workspace/list-tab/DetailBody'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { DetailHeader } from '@/workspace/list-tab/DetailHeader'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { PageLink } from '@/components/PageLink'
import { TechnicalDetails } from '@/workspace/list-tab/TechnicalDetails'
import { attachableTime, shortUrl } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { downloadsClient } from './client'
import { DownloadPreview } from './DownloadPreview'
import { DownloadProgress } from './DownloadProgress'
import { attachablesClient } from '@/lib/clients'


const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })

/**
 * One download in full, on the page the list tabs share (DetailHeader, DetailBody): its progress
 * or what went wrong, the file itself once it finished, and where it came from and where it is
 * under "Technical details".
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
  const run = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const path = `${download.dir}/${download.file}`
  const done = download.state === 'completed'

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <DetailHeader
        onBack={onBack}
        icon={<FileTypeIcon file={downloadName(download)} className="size-4 shrink-0 text-muted-foreground" />}
        title={downloadName(download)}
        badges={download.byAgent && <Badge variant="outline">Agent</Badge>}
        sent={sent}
        facts={[done && formatSize(download.receivedBytes), shortUrl(download.page.url || download.url), attachableTime(download)].filter(Boolean).join(' · ')}
        actions={
          isOpenableDownload(download) && (
            <Button variant="outline" size="sm" onClick={() => run(downloadsClient.open(sessionId, download.id))}>
              <ExternalLinkIcon data-icon="inline-start" />
              Open
            </Button>
          )
        }
        attached={attached}
        onAttach={() => run(attachablesClient.attach(chatId, download.id, !attached))}
        menu={done ? [{ icon: CopyIcon, label: 'Copy path', onSelect: () => run(navigator.clipboard.writeText(path)) }] : []}
        onReveal={() => run(attachablesClient.reveal(sessionId, download.id))}
        onDelete={onDelete}
        // A download still coming in is cancelled, not deleted.
        deleteDisabled={download.state === 'progressing'}
      />
      <DetailBody error={error}>
        {download.state === 'progressing' && (
          <div className="flex items-end gap-3 px-1.5">
            <div className="min-w-0 flex-1">
              <DownloadProgress download={download} />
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
        {done && <DownloadPreview sessionId={sessionId} download={download} />}
        <TechnicalDetails>
          <DetailFacts
            rows={[
              ['From page', <PageLink key="page" url={download.page.url} />],
              ['File URL', <span key="url" className="break-all">{download.url}</span>],
              ['Type', download.mimeType],
              ['Started', dateTime.format(download.createdAt)],
              ['Finished', download.finishedAt && dateTime.format(download.finishedAt)]
            ]}
          />
          {done && <CopyField label="Saved to" value={path} />}
        </TechnicalDetails>
      </DetailBody>
    </div>
  )
}

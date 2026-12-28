import { useState } from 'react'
import { DownloadIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { formatSize } from '../../files/shared'
import { downloadName, type Download } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { DeleteArtifactDialog } from '@/workspace/list-tab/DeleteArtifactDialog'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { ListRow } from '@/workspace/list-tab/ListRow'
import { ListRowThumbnail } from '@/workspace/list-tab/ListRowThumbnail'
import { useArtifactImage } from '@/hooks/use-artifact-image'
import { ARTIFACT_DRAG_TYPE, attachableTime, shortUrl } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { DownloadProgress } from './DownloadProgress'
import { DownloadView } from './DownloadView'
import { downloadRendererKind } from './kind'
import { DOWNLOAD_STATE_LABELS } from './labels'
import { attachablesClient } from '@/lib/clients'


/**
 * The files the session's browser downloaded (the user's and the agent's), newest first, and the
 * selected one, in the shell the other list tabs share (ListDetail).
 */
export function DownloadsPanel({
  sessionId,
  chatId,
  downloads,
  attached,
  sent,
  selected,
  onSelect
}: {
  sessionId: string
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId
  downloads: Download[]
  /** Ids going out with the next message. */
  attached: string[]
  /** Ids already sent with a message. */
  sent: Set<string>
  selected: string | null
  onSelect: (id: string | null) => void
}) {
  const [deleting, setDeleting] = useState<Download | null>(null)
  const [error, setError] = useState('')

  if (!downloads.length) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <DownloadIcon />
          </EmptyMedia>
          <EmptyTitle>No downloads yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <>
      <ListDetail
        items={[...downloads].reverse()}
        selected={selected}
        onSelect={onSelect}
        error={error}
        renderRow={(d, row) => (
          <DownloadRow key={d.id} sessionId={sessionId} download={d} state={attached.includes(d.id) ? 'attached' : sent.has(d.id) ? 'sent' : null} {...row} />
        )}
        renderDetail={(d, { onBack }) => (
          <DownloadView
            key={d.id}
            sessionId={sessionId}
            chatId={chatId}
            download={d}
            attached={attached.includes(d.id)}
            sent={sent.has(d.id)}
            onBack={onBack}
            onDelete={() => setDeleting(d)}
          />
        )}
      />
      <DeleteArtifactDialog
        artifact={deleting}
        noun="download"
        onClose={() => setDeleting(null)}
        onDelete={(a) => {
          setDeleting(null)
          setError('')
          if (a.id === selected) onSelect(null)
          void attachablesClient.delete(sessionId, a.id).catch((err) => setError(errorMessage(err)))
        }}
      />
    </>
  )
}

/** One download in the list: its picture or file icon, the file name, then its size (or progress), where it came from and the time. */
function DownloadRow({
  sessionId,
  download,
  active,
  stacked,
  state,
  onSelect
}: {
  sessionId: string
  download: Download
  active: boolean
  stacked: boolean
  state: 'attached' | 'sent' | null
  onSelect: () => void
}) {
  const thumbnail = useArtifactImage(sessionId, download.id, downloadRendererKind.thumbnail?.(download))
  const progressing = download.state === 'progressing'
  return (
    <ListRow
      dragType={ARTIFACT_DRAG_TYPE}
      dragId={download.id}
      leading={
        <ListRowThumbnail src={thumbnail}>
          <FileTypeIcon file={downloadName(download)} className="size-4" />
        </ListRowThumbnail>
      }
      title={downloadName(download)}
      state={state}
      badges={
        <>
          {download.byAgent && <Badge variant="outline">Agent</Badge>}
          {download.state === 'interrupted' && <Badge variant="destructive">{DOWNLOAD_STATE_LABELS.interrupted}</Badge>}
          {download.state === 'cancelled' && <Badge variant="secondary">{DOWNLOAD_STATE_LABELS.cancelled}</Badge>}
        </>
      }
      facts={
        !progressing && (
          <span className="truncate">
            {download.state === 'completed' && `${formatSize(download.receivedBytes)} · `}
            {shortUrl(download.page.url || download.url)}
          </span>
        )
      }
      time={progressing ? undefined : attachableTime(download)}
      active={active}
      stacked={stacked}
      onSelect={onSelect}
    >
      {progressing && <DownloadProgress download={download} label={`Downloading ${downloadName(download)}`} />}
    </ListRow>
  )
}

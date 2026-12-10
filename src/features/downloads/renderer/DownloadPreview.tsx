import { FilePreview } from '../../files/renderer'
import type { Download } from '../shared'
import { downloadsClient } from './client'


/** A finished download, previewed by type (FilePreview). */
export function DownloadPreview({ sessionId, download }: { sessionId: string; download: Download }) {
  return (
    <FilePreview
      sessionId={sessionId}
      artifactId={download.id}
      file={download.file}
      mimeType={download.mimeType}
      loadText={() => downloadsClient.text(sessionId, download.id)}
    />
  )
}

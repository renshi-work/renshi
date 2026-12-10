import { formatSize } from '../../files/shared'
import { downloadName, type Download } from '../shared'
import { Progress } from '@renshi/design/components/progress'
import { cn } from '@/lib/utils'

/** A bar and "1.2 MB of 4.0 MB" (the bar pulses when the size is unknown). */
export function DownloadProgress({ download }: { download: Download }) {
  const { receivedBytes, totalBytes } = download
  return (
    <span className="flex flex-col gap-1">
      <Progress
        value={totalBytes ? Math.min(100, (receivedBytes / totalBytes) * 100) : 100}
        aria-label={`Downloading ${downloadName(download)}`}
        className={cn(!totalBytes && 'animate-pulse')}
      />
      <span className="text-xs text-muted-foreground tabular-nums">
        {formatSize(receivedBytes)}
        {totalBytes ? ` of ${formatSize(totalBytes)}` : ''}
      </span>
    </span>
  )
}

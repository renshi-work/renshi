import { formatSize } from '../../files/shared'
import type { Download } from '../shared'
import { Progress } from '@renshi/design/components/progress'
import { cn } from '@/lib/utils'

/** How far: the bytes in, and those expected (0 when the server did not say). */
export type DownloadBytes = Pick<Download, 'receivedBytes' | 'totalBytes'>

/**
 * A bar and "1.2 MB of 4.0 MB" (the bar pulses when the size is unknown), named by `label` ("Downloading invoice.pdf").
 * `inline`: the words before a short bar, on one line (a draft's Send waiting for downloads, in the composer).
 */
export function DownloadProgress({ download, label, inline }: { download: DownloadBytes; label: string; inline?: boolean }) {
  const { receivedBytes, totalBytes } = download
  return (
    <span className={cn('flex', inline ? 'shrink-0 items-center gap-2' : 'flex-col gap-1')}>
      <Progress
        value={totalBytes ? Math.min(100, (receivedBytes / totalBytes) * 100) : 100}
        aria-label={label}
        className={cn(inline && 'order-last w-14', !totalBytes && 'animate-pulse')}
      />
      <span className="text-xs text-muted-foreground tabular-nums">
        {formatSize(receivedBytes)}
        {totalBytes ? ` of ${formatSize(totalBytes)}` : ''}
      </span>
    </span>
  )
}

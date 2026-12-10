import type { DownloadState } from '../shared'

export const DOWNLOAD_STATE_LABELS: Record<DownloadState, string> = {
  progressing: 'Downloading',
  completed: 'Downloaded',
  cancelled: 'Cancelled',
  interrupted: 'Failed'
}

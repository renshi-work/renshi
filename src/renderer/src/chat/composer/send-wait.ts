import type { Attachable } from '../../../../shared/attachables'
import type { BrowserId } from '../../../../shared/core/ids'
import { isDownload } from '../../../../features/downloads/shared'
import type { DownloadBytes } from '../../../../features/downloads/renderer'

/** What a draft's Send waits for (open question 3 of views before the first message): its browsers' downloads in progress. */
export interface SendWait {
  /** "Send waits for Tidemail's download". */
  text: string
  /** Their bytes together; `totalBytes` 0 when one size is unknown. */
  bytes: DownloadBytes
  /** Their ids: Cancel download stops them, and Send goes on. */
  downloads: string[]
}

/** The row's words, or null when no download of the session runs. `name`: a browser of the session's name, if it is still open. */
export function sendWait(attachables: Attachable[], name: (id: BrowserId) => string | undefined): SendWait | null {
  const running = attachables.filter(isDownload).filter((d) => d.state === 'progressing')
  if (!running.length) return null
  const [first] = running
  const browser = first.browser && name(first.browser)
  const text = running.length > 1 ? `Send waits for ${running.length} downloads` : browser ? `Send waits for ${browser}’s download` : 'Send waits for a download'
  const receivedBytes = running.reduce((n, d) => n + d.receivedBytes, 0)
  // One size unknown: the whole is too.
  const totalBytes = running.every((d) => d.totalBytes) ? running.reduce((n, d) => n + d.totalBytes, 0) : 0
  return { text, bytes: { receivedBytes, totalBytes }, downloads: running.map((d) => d.id) }
}

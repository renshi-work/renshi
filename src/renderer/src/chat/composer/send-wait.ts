import type { Attachable } from '../../../../shared/attachables'
import type { BrowserId } from '../../../../shared/core/ids'
import { isDownload } from '../../../../features/downloads/shared'

/** What a draft's Send waits for (open question 3 of views before the first message): its browsers' downloads in progress. */
export interface SendWait {
  /** "Send waits for Tidemail's download". */
  text: string
  /** "1.2 of 4.0 MB"; only the bytes received when the size is unknown. */
  amount: string
  /** 0–100, or null when the size is unknown. */
  value: number | null
}

const UNITS = ['B', 'KB', 'MB', 'GB'] as const
const unitOf = (bytes: number) => Math.max(0, Math.min(UNITS.length - 1, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024))))
const inUnit = (bytes: number, unit: number) => (unit ? (bytes / 1024 ** unit).toFixed(1) : String(bytes))

/** "1.2 of 4.0 MB": both in the total's unit. */
export function waitAmount(received: number, total: number): string {
  const unit = unitOf(total || received)
  return total ? `${inUnit(received, unit)} of ${inUnit(total, unit)} ${UNITS[unit]}` : `${inUnit(received, unit)} ${UNITS[unit]}`
}

/** The row's words, or null when no download of the session runs. `name`: a browser of the session's name, if it is still open. */
export function sendWait(attachables: Attachable[], name: (id: BrowserId) => string | undefined): SendWait | null {
  const running = attachables.filter(isDownload).filter((d) => d.state === 'progressing')
  if (!running.length) return null
  const [first] = running
  const browser = first.browser && name(first.browser)
  const text = running.length > 1 ? `Send waits for ${running.length} downloads` : browser ? `Send waits for ${browser}’s download` : 'Send waits for a download'
  const received = running.reduce((n, d) => n + d.receivedBytes, 0)
  // One size unknown: the whole is too.
  const total = running.every((d) => d.totalBytes) ? running.reduce((n, d) => n + d.totalBytes, 0) : 0
  return { text, amount: waitAmount(received, total), value: total ? Math.min(100, (received / total) * 100) : null }
}

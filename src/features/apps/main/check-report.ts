import { hasUntrusted, untrusted, UNTRUSTED_RULE } from '../../../shared/core/untrusted'
import type { AppReport, PreviewLook } from '../shared'

/**
 * check_app's words on a render. What the page showed came from the services it reads (a ticket's text in an error, an
 * address it built from one): its errors and requests go to the agent fenced (`untrusted`), as the preview's
 * notifications do (`NotificationCenter.tryCheck`).
 */

/** The source the fences name for what the page wrote. */
const APP_PAGE = 'app page'

/** Whether it settled, the size and theme of its picture, its errors, its requests with their status. */
export function renderLines(report: AppReport, look: PreviewLook = {}): string[] {
  const lines = [report.settled ? 'Rendered; no request pending.' : 'Rendered, but requests were still pending after 20 s.']
  const width = look.width ?? (report.rect && Math.round(report.rect.width))
  if (width) lines.push(`Screenshot: the page ${width} px wide${look.width ? '' : " (the user's pane)"}${look.theme ? `, ${look.theme} theme` : ''}.`)
  lines.push(report.errors.length ? `Errors:\n${untrusted(APP_PAGE, report.errors.map((e) => `- ${e}`).join('\n'))}` : 'No errors.')
  if (report.requests.length) {
    const each = report.requests.map((r) => `- ${r.method} ${r.url} → ${r.error ? `failed: ${r.error}` : (r.status ?? 'pending')}${r.ms !== undefined ? ` (${r.ms} ms)` : ''}`)
    lines.push(`Requests:\n${untrusted(APP_PAGE, each.join('\n'))}`)
  }
  return lines
}

/** The rule line before the first fence of a tool's answer, as before a message's (`outgoingMessage`). */
export function withUntrustedRule(lines: string[]): string[] {
  const first = lines.findIndex(hasUntrusted)
  return first < 0 ? lines : [...lines.slice(0, first), UNTRUSTED_RULE, ...lines.slice(first)]
}

import { extname, join } from 'node:path'
import { formatSize } from '../../files/shared'
import { untrusted, WEB_PAGE } from '../../../shared/core/untrusted'
import { downloadName, type Download } from '../shared'

/** The list of the session's downloads in its context folder. */
export const DOWNLOADS_INDEX = 'downloads.md'

const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const fileType = (file: string) => extname(file).slice(1).toLowerCase() || 'unknown type'

/** One line per download, newest first: the `list_downloads` result and the body of downloads.md. */
export function downloadsMarkdown(downloads: Download[]): string {
  if (!downloads.length) return 'No files have been downloaded in this session.'
  return [...downloads]
    .reverse()
    .map((d) => {
      const type = d.mimeType || fileType(downloadName(d))
      const state = d.state === 'completed' ? '' : `, ${d.state}${d.error ? `: ${d.error}` : ''}`
      const by = d.byAgent ? 'by the agent' : 'by the user'
      return `- ${downloadName(d)} (${type}, ${formatSize(d.receivedBytes)}${state}, ${when(d.createdAt)}, from ${d.page.url || d.url}, ${by}) → ${join(d.dir, d.file)}`
    })
    .join('\n')
}

/** downloads.md in the session's context folder. */
export function downloadsIndex(downloads: Download[]): string {
  return `# Downloads\n\nFiles downloaded in the browser during this session, newest first.\n\n${downloadsMarkdown(downloads)}\n`
}

/** What `wait_for_download` answers. */
export function downloadResult(download: Download | null, timeoutSeconds: number): string {
  if (!download) {
    return `No file was downloaded within ${timeoutSeconds} s. If the page shows a save or export dialog, finish it with the browser tools first.`
  }
  const path = join(download.dir, download.file)
  const name = downloadName(download)
  const type = download.mimeType || fileType(name)
  switch (download.state) {
    case 'completed':
      return `Downloaded ${name} (${type}, ${formatSize(download.receivedBytes)}) to ${path}, from ${download.page.url || download.url}.`
    case 'progressing': {
      const total = download.totalBytes ? ` of ${formatSize(download.totalBytes)}` : ''
      return `${name} is still downloading (${formatSize(download.receivedBytes)}${total} after ${timeoutSeconds} s). Call wait_for_download again to keep waiting. It will be saved to ${path}.`
    }
    case 'cancelled':
      return `The download of ${name} was cancelled.`
    case 'interrupted':
      return `The download of ${name} failed: ${download.error ?? 'interrupted'}`
  }
}

/** An attached download as the agent sees it, appended to the user's message. Its name, addresses and page title are the site's: fenced. */
export function downloadPrompt(d: Download): string {
  const who = d.byAgent ? 'You downloaded' : 'The user downloaded'
  const lines = [
    '# Downloaded file',
    `${who} this file in the embedded browser at ${when(d.createdAt)}.`,
    `- Name: ${untrusted(WEB_PAGE, downloadName(d))}`
  ]
  if (d.page.url) lines.push(`- From the page: ${untrusted(WEB_PAGE, d.page.url)}${d.page.title ? `, titled ${untrusted(WEB_PAGE, d.page.title)}` : ''}`)
  if (d.state === 'completed') {
    lines.push(
      `- File: ${join(d.dir, d.file)} (${d.mimeType || fileType(downloadName(d))}, ${formatSize(d.receivedBytes)})`,
      `- Download URL: ${untrusted(WEB_PAGE, d.url)}`,
      '',
      'Read it to verify its contents against what the page promised. Never execute a downloaded file.'
    )
  } else {
    lines.push(
      `The download did not finish (${d.state}${d.error ? `: ${d.error}` : ''}), so there is no complete file.`,
      `- Download URL: ${untrusted(WEB_PAGE, d.url)}`
    )
  }
  return lines.join('\n')
}

/** The briefing's "# Downloads" section (in the Browser part), given the session's downloads folder. */
export function downloadsBriefing(downloadsFolder: string): string {
  return `# Downloads
- Files downloaded in the browser, by you or by the user, are saved under ${downloadsFolder}/<time>-<id>/<file name> (never anywhere else) and listed in the user's Downloads tab.
- After an action that should produce a file (an export, "Download PDF", a report, an invoice), call wait_for_download on the "qa" server: it returns the file's path once the download finished, or what went wrong. list_downloads lists every download of the session.
- Opening a file URL with browser_navigate reports an error while the file still downloads: call wait_for_download after it.
- Checking the file is part of the test: compare its name, type and size with what the UI promised, read CSV, JSON and text files directly, and inspect PDFs, spreadsheets and archives with command-line tools (unzip -l, python, pdftotext). Never execute a downloaded file.`
}

/** The briefing's line on an attached download, in "Artifacts from the user". */
export const DOWNLOADED_FILE_BRIEFING = '- "Downloaded file": a file downloaded in the browser, with its path. Read it when the message is about it.'

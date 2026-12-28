import { defineContract } from '../../../shared/ipc-contract'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { type FileContent, isOpenableFile } from '../../files/shared'

export type DownloadState = 'progressing' | 'completed' | 'cancelled' | 'interrupted'

/**
 * A file one of the session's browsers downloaded (the user's click or the agent's): an Attachable kept in
 * <session files folder>/downloads/<time>-<id>/ and listed in the Downloads tab.
 */
export interface Download {
  kind: 'download'
  id: string
  /** Holds the file and download.json. */
  dir: string
  createdAt: number
  /** The chat driving the browser it came from, when one did. */
  capturedIn?: ChatId
  /** The session's browser it came from (older downloads: unknown). */
  browser?: BrowserId
  /**
   * File name inside `dir`: the name the server suggested, sanitized, with `.download` added when it is code
   * (`CODE_EXTENSIONS`), so no test runner or module loader below the working folder picks it up.
   */
  file: string
  /** The real name, when `file` differs from it (a code file kept as `.download`); `downloadName` reads it. */
  name?: string
  /** MIME type the server sent; may be empty or wrong, the extension is the better hint. */
  mimeType: string
  /** Bytes expected; 0 when the server did not say. */
  totalBytes: number
  receivedBytes: number
  state: DownloadState
  finishedAt?: number
  /** Why it stopped (interrupted). */
  error?: string
  /** The URL the file came from (last of the redirect chain). */
  url: string
  /** The tab it was started from, as it was then. */
  page: { url: string; title: string }
  /** The agent's browser tools were active when it started (see BrowserTabs.setAgent). */
  byAgent: boolean
}

/** A finished download Renshi may open with the default app; programs and scripts never are. */
export const isOpenableDownload = (d: Download) => d.state === 'completed' && isOpenableFile(d.file)

/** What the renderer asks of main about downloads: `window.api.downloads`. */
export interface DownloadsCalls {
  /** Stops a download in progress; it stays listed as cancelled. */
  cancel(sessionId: string, downloadId: string): Promise<void>
  /** Opens a finished download with the default app (document and image types only, never programs). */
  open(sessionId: string, downloadId: string): Promise<void>
  /** A downloaded file's text, for the preview. */
  text(sessionId: string, downloadId: string): Promise<FileContent>
}

export const downloadsContract = defineContract<DownloadsCalls>('downloads', {
  calls: { cancel: 'invoke', open: 'invoke', text: 'invoke' }
})

export { downloadSharedKind, isDownload } from './kind'
export { CODE_EXTENSIONS, downloadName } from './name'

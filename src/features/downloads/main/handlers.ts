import type { Handlers } from '../../../shared/ipc-contract'
import type { FileContent } from '../../files/shared'
import { keptFile } from '../../files/main'
import { isOpenableDownload, type DownloadsCalls } from '../shared'
import type { SessionDownloads } from './session-downloads'

/** What the IPC handlers need from the app. */
export interface DownloadsHandlersDeps {
  /** The downloads of an open session (throws when it is not open). */
  downloads(sessionId: string): SessionDownloads
  /** Opens a file with the default app; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  /** A file's text for a preview. */
  readText(dir: string, file: string): Promise<FileContent>
  /** "Finder", "File Explorer"…: where a file that is not opened from the app can be shown. */
  fileManager: string
}

/** Main's side of `window.api.downloads`. */
export function downloadsHandlers(deps: DownloadsHandlersDeps): Handlers<DownloadsCalls> {
  return {
    cancel: (sessionId, id) => deps.downloads(sessionId).cancel(id),
    async open(sessionId, id) {
      const download = deps.downloads(sessionId).get(id)
      if (!isOpenableDownload(download)) throw new Error(`This type of file is not opened from the app. Show it in ${deps.fileManager} instead.`)
      const error = await deps.openPath(keptFile(download.dir, download.file))
      if (error) throw new Error(error)
    },
    text(sessionId, id) {
      const download = deps.downloads(sessionId).get(id)
      keptFile(download.dir, download.file)
      return deps.readText(download.dir, download.file)
    }
  }
}

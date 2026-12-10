import { defineContract } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { FileContent, FolderEntry } from '../../files/shared'
import type { UploadItem } from './types'

export type * from './types'
export * from './uploads'
export { uploadRefSharedKind, uploadSharedKind } from './kind'

/**
 * What the renderer asks of main about uploads: `window.api.uploads`. `file` is a file or folder inside an uploaded
 * folder ("/"-separated); without it, the upload's copy itself.
 */
export interface UploadsCalls {
  /** Copies files, folders, images and texts into the session and attaches them to the chat's next message; their ids, in order. */
  add(chatId: ChatId, items: UploadItem[]): Promise<string[]>
  /** Files copied in the OS file manager (the clipboard holds their paths, not their bytes). */
  clipboardPaths(): Promise<string[]>
  /** "Upload from computer…": files and folders the user picks; empty when cancelled. */
  pick(): Promise<string[]>
  /** "Screenshot the page": the chat's page as it is now, uploaded and attached; its id. */
  screenshot(chatId: ChatId): Promise<string[]>
  /** An uploaded file's text, for the preview (and "Insert as text"). */
  text(sessionId: string, uploadId: string, file?: string): Promise<FileContent>
  /** Opens an uploaded file with the default app (document and image types only, never programs). */
  open(sessionId: string, uploadId: string, file?: string): Promise<void>
  /** "Download…": saves a copy of an uploaded file where the user picks; its path, null when cancelled. */
  save(sessionId: string, uploadId: string, file?: string): Promise<string | null>
  /** Shows the upload, or a file or folder inside an uploaded folder, in the file manager. */
  reveal(sessionId: string, uploadId: string, file?: string): Promise<void>
  /** The files and folders of an uploaded folder's copy, every level, folders first, dot files included. */
  entries(sessionId: string, uploadId: string): Promise<FolderEntry[]>
  /** The pill that takes a file or folder inside an uploaded folder to the chat's next message; its id (the one already attached, if any). */
  attachPart(chatId: ChatId, uploadId: string, file: string): Promise<string>
}

export const uploadsContract = defineContract<UploadsCalls>('uploads', {
  calls: {
    add: 'invoke',
    clipboardPaths: 'invoke',
    pick: 'invoke',
    screenshot: 'invoke',
    text: 'invoke',
    open: 'invoke',
    save: 'invoke',
    reveal: 'invoke',
    entries: 'invoke',
    attachPart: 'invoke'
  }
})

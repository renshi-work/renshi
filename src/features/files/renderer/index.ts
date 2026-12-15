export { isImageFile } from './preview'
export { SentComments } from './SentComments'

// ---- the page of an open file, shared by the tabs that open one (./page, see ../CLAUDE.md) ----
export { FilePage, type FilePageProps } from './page/FilePage'
export { FileHeader } from './page/FileHeader'
export { UnsavedFilesDialog, type UnsavedFile } from './page/UnsavedFilesDialog'
export {
  createOpenFiles,
  dropOpenFiles,
  keptFilesOf,
  keptOpenFiles,
  type DiskChange,
  type DiskFile,
  type FilesAdapter,
  type OpenFile,
  type OpenFiles,
  type WriteResult
} from './page/open-files'
export { canSaveFile, saveOpenFile } from './page/save-host'
export { documentMediaSrc, fileView, isTextView } from './page/views'
export type { OpenElsewhere, PageComments, PageHeaderProps, PageMenuItem, Passage, PathSegment, ShownVersion } from './page/types'
export { useAddToChat } from './page/add-to-chat'

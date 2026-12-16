export { isImageFile } from './preview'
export { copiedFiles, givenFiles, pastedFiles } from './given-files'
export { SentComments } from './SentComments'

// ---- the page of an open file, shared by the tabs that open one (./page, see ../CLAUDE.md) ----
export { FilePage, type FilePageProps } from './page/FilePage'
export { FileHeader } from './page/FileHeader'
export { PageContextItems } from './page/PageContextItems'
export { askToSave, UnsavedQuestion, type UnsavedSet } from './page/unsaved-question'
export { tellRestored } from './page/restored'
export {
  anyUnsaved,
  createOpenFiles,
  dropOpenFiles,
  keptOpenFiles,
  type BackedUp,
  type DiskChange,
  type DiskFile,
  type FilesAdapter,
  type OpenFile,
  type OpenFiles,
  saveByThemselves,
  type WriteResult
} from './page/open-files'
export { canSaveFile, saveOpenFile } from './page/save-host'
export { linkedPaths } from './page/links'
export { documentMediaSrc, fileView, isTextView } from './page/views'
export type { OpenElsewhere, PageComments, PageHeaderProps, PageMenuItem, Passage, PathFile, PathSegment, ShownVersion } from './page/types'
export { useAddToChat } from './page/add-to-chat'

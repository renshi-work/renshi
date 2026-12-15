/** The Project files feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export { filesTab, type FilesTabContext } from './tab'
export { fileRefRendererKind } from './kind'
export { projectFilesClient } from './client'
export { PROJECT_FILE_DRAG_TYPE } from './drag'
export { openFileLink } from './file-links'
export { useUnsavedFiles } from './session-files'
export { tellRestored } from './restored'
export { askUnsaved, UnsavedQuestion } from './unsaved-question'

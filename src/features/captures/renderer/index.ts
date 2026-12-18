/** The Captures feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export { capturesTab } from './tab'
export { annotationRendererKind, clipRendererKind, recordingRendererKind, screenshotRendererKind } from './kind'
export { AnnotationDialog } from './AnnotationDialog'
export { ScreenshotEditor, type ScreenshotStart } from './ScreenshotEditor'
export { startRecording, stopRecording } from './recorder'
export { formatDuration } from './lib'
export { RecordingSavedRow } from './RecordingSavedRow'
export { capturesClient } from './client'

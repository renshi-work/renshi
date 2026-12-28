/** The Uploads feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionUploads, type UploadTarget, type UploadsHost, type UploadsLedger } from './session-uploads'
export { uploadsHandlers, type UploadsHandlersDeps } from './handlers'
export { uploadKind, uploadRefKind } from './kind'
export { imageHeader, type AgentImage, type DecodedImage, type ImageCodec } from './images'
export { clipboardFilePaths, electronImages, imageForAgent, writeClipboardFiles } from './electron'

/** The Captures feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionCaptures, type CaptureChat, type CaptureSource, type CapturesHost, type CapturesLedger, type ClipRequest } from './session-captures'
export { TabCaptures, type CaptureTabHost, type ClipFrame } from './tab-captures'
export { capturesHandlers, type CaptureTarget, type CapturesHandlersDeps } from './handlers'
export { annotationKind, clipKind, recordingKind, screenshotKind } from './kind'
export { electronPngs } from './electron'
export type { PickResult, PngCodec, PngPicture } from './write'

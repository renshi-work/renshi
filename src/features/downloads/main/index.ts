/** The Downloads feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionDownloads, type DownloadsHost, type DownloadsLedger, type WillDownload } from './session-downloads'
export { registerDownloadTools, type DownloadToolsContext } from './tools'
export { downloadsHandlers, type DownloadsHandlersDeps } from './handlers'
export { DOWNLOADED_FILE_BRIEFING, DOWNLOADS_INDEX, downloadsBriefing } from './agent-text'
export { downloadKind } from './kind'

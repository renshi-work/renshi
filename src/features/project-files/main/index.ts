/** The Project files feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionProjectFiles, type ProjectFilesHost, type ProjectFilesLedger } from './slice'
export { projectFilesHandlers, type ProjectFilesHandlersDeps } from './handlers'
export { fileRefKind } from './kind'
export { fileRefPrompt } from './agent-text'

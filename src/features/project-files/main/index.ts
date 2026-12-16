/** The Project files feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionProjectFiles, type ProjectFilesHost, type ProjectFilesLedger } from './slice'
export { projectFilesHandlers, type ProjectFilesHandlersDeps } from './handlers'
export { ProjectFileComments, type ProjectFileCommentsData } from './comments'
export { fileRefKind } from './kind'
export { fileRefPrompt } from './agent-text'

/** The Notes feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { createNotesStore, type NotesStore } from './store'
export { NotesSlice, type NotesSliceHost } from './slice'
export { notesHandlers, type NotesHandlersDeps } from './handlers'
export { notesFiles } from './electron'

import { app } from 'electron'
import { join } from 'node:path'
import { createNotesStore } from './store'

/** The app's notes, in `userData/notes`: the only file of this feature's main side that imports Electron. */
export const notesFiles = createNotesStore(() => join(app.getPath('userData'), 'notes'))

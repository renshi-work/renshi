import { defineContract } from '../../../shared/ipc-contract'
import type { SessionNotes } from './types'

export type * from './types'

/** What the renderer asks of main about a session's notepad: `window.api.notes`. */
export interface NotesCalls {
  /** The session's notes, null until something was written in it. */
  get(sessionId: string): Promise<SessionNotes | null>
  /** Saves the notes now (the Notes tab debounces typing). A session made again elsewhere gets them; a deleted one does not. */
  save(sessionId: string, doc: SessionNotes['doc']): Promise<void>
}

export const notesContract = defineContract<NotesCalls>('notes', {
  calls: { get: 'invoke', save: 'invoke' }
})

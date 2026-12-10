import type { Handlers } from '../../../shared/ipc-contract'
import type { NotesCalls } from '../shared'
import type { NotesStore } from './store'

/** What the IPC handlers need from the app. */
export interface NotesHandlersDeps {
  store: Pick<NotesStore, 'load' | 'save'>
  /** Where a save for this session goes: the session, or the one it was made again as; null once it is gone. */
  target(sessionId: string): string | null
}

/** Main's side of `window.api.notes`. */
export function notesHandlers(deps: NotesHandlersDeps): Handlers<NotesCalls> {
  return {
    get: async (sessionId) => deps.store.load(sessionId),
    async save(sessionId, doc) {
      // A session deleted meanwhile (its Notes tab saving as it unmounts) leaves no notes file behind.
      const target = deps.target(sessionId)
      if (target) deps.store.save(target, doc)
    }
  }
}

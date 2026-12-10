import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord, readJson, writeJsonAtomic } from '../../../main/platform'
import type { SessionNotes } from '../shared'

/** The sessions' notepads on disk: one `<session id>.json` (TipTap JSON + `updatedAt`) per session in one folder. */
export interface NotesStore {
  load(sessionId: string): SessionNotes | null
  /** Written right away: the renderer debounces typing. */
  save(sessionId: string, doc: SessionNotes['doc']): void
  /** The session is deleted: its notes go with it. */
  remove(sessionId: string): void
  /** A session made again elsewhere (a blank session's environment or branch changed) keeps its notes. */
  copy(fromId: string, toId: string): void
  /** The notes hold some text (an empty doc left by opening the tab does not count): the session is not blank. */
  written(sessionId: string): boolean
}

/** The notes kept in `dir()` (`userData/notes` in the app, see ./electron.ts). */
export function createNotesStore(dir: () => string): NotesStore {
  const file = (id: string) => join(dir(), `${id}.json`)
  const store: NotesStore = {
    // A broken file is kept aside (never written over by the next keystroke) and reads as no notes.
    load: (id) => readJson<SessionNotes | null>(file(id), { fallback: null, guard: (v) => isRecord(v) && isRecord(v.doc) }),
    save(id, doc) {
      writeJsonAtomic(file(id), { doc, updatedAt: Date.now() } satisfies SessionNotes)
    },
    remove(id) {
      rmSync(file(id), { force: true })
    },
    copy(fromId, toId) {
      const notes = store.load(fromId)
      if (notes) store.save(toId, notes.doc)
    },
    written(id) {
      const notes = store.load(id)
      return !!notes && JSON.stringify(notes.doc).includes('"text"')
    }
  }
  return store
}

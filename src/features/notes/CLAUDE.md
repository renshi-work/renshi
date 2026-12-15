# Notes

The Notes tab of the session workspace (⌘⇧N, `SHORTCUTS.showNotes`): a per-session notepad the agent does not see.

## Behaviour

- `NotesPanel` loads the session's notes when the tab shows and saves them 500 ms after typing stops, on blur and
  when the tab goes away. The editor is core's TipTap stack (`@/editor` `NoteEditor`, JSON mode;
  `src/renderer/src/editor/CLAUDE.md`; web links open on click, and their icons are fetched, as the user wrote them),
  with find and replace floating over the note's top right corner (features/find `useFind` on
  `editorFindTarget`, marks along the scrollbar).
- Notes live in `userData/notes/<session id>.json` (`{ doc, updatedAt }`, TipTap JSON), never in the session file or
  its folder: they are removed with the session, follow it when a blank session is made again elsewhere
  (`SessionManager.reconfigure`), and a save for a session deleted meanwhile (the tab saving as it unmounts) writes
  nothing.
- Notes holding text keep a session from being blank (⌘N does not reuse it, a launch does not delete it); an empty doc
  left by opening the tab does not count.

## Seams

- `shared/`: `SessionNotes` (the stored doc) and the IPC contract `notesContract` (`window.api.notes`, in `CONTRACTS`,
  both `invoke`): `get(sessionId)` (null until something was written), `save(sessionId, doc)`.
- `main/store.ts`: `createNotesStore(dir)` = `NotesStore` (`load`, `save` written at once, `remove`, `copy`,
  `written`), plain Node. `main/electron.ts`: `notesFiles` on `userData/notes`, the only file importing Electron.
  Core's `SessionManager` calls `notesFiles.remove` on delete and `notesFiles.copy` on reconfigure.
- `main/slice.ts`: `NotesSlice` (`session.notes`), a session slice whose `blocksBlank()` is the injected
  `written()`; `Session.blank()` asks every slice.
- `main/handlers.ts`: `notesHandlers({ store, target })`; `target` is `SessionManager.notesTarget` (the session, or
  the one it was made again as; null once gone).
- `renderer/`: `notesTab` (the workspace tab entry, composed in core's `workspace/tabs.ts`), `NotesPanel`,
  `notesClient`.
- Tests (Node): the store in a temp folder (save / load / remove / copy / written, the slice), the handlers.

/** What a session's notes slice needs from it. */
export interface NotesSliceHost {
  /** Its notes hold some text (`NotesStore.written` for its id). */
  written(): boolean
}

/**
 * A session's notes as the session sees them (`session.notes`): written notes keep it from being blank, so `quickStart` does
 * not reuse it and a launch does not delete it (core's `SessionSlice.blocksBlank`). The notes themselves are saved by the Notes tab through the contract.
 */
export class NotesSlice {
  constructor(private host: NotesSliceHost) {}

  blocksBlank(): boolean {
    return this.host.written()
  }
}

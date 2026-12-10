/**
 * The notes feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

/** The session's notepad (Notes tab): a TipTap/ProseMirror JSON document. */
export interface SessionNotes {
  doc: Record<string, unknown>
  updatedAt: number
}

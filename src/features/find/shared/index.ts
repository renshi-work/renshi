/**
 * The find commands main's menu forwards to the renderer (members of core's `AppCommand`, src/shared/events.ts):
 * the browser on screen's find takes them, else the find host on screen (a document's find row, Settings' search).
 */
export type FindCommand =
  /** Find (⌘F) and Find and Replace (`replace`). */
  | { type: 'find'; replace?: boolean }
  /** The next / previous match of the find on screen (⌘G, ⇧⌘G, F3), opening it when it is closed. */
  | { type: 'find-step'; offset: 1 | -1 }
  /** macOS ⌘E: the document's selection becomes the find query, without opening the row. */
  | { type: 'find-use-selection' }

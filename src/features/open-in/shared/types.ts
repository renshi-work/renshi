/**
 * The open-in feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

/** An installed app a session folder can be opened in (Finder, a terminal or an editor), or a web browser for links. */
export interface OpenInApp {
  id: string
  name: string
  kind: 'files' | 'terminal' | 'editor' | 'browser'
  /** The app's icon as a data URL, when the OS provides one. */
  icon?: string
}

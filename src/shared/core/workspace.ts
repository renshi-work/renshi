/**
 * The session workspace's fixed tabs.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The fixed tabs on the right of a session; the session's browsers come first, before them, and are not part of this list. */
export type WorkspaceTab = 'artifacts' | 'captures' | 'downloads' | 'uploads' | 'tests' | 'batches' | 'files' | 'changes' | 'notes' | 'context'

import type { WorkspaceTab } from '../../../shared/core/workspace'
import { createStore, useStore } from '@/lib/store'

/** The tabs the session on screen lacks (`absentWorkspaceTabs`) and those its + menu leaves out (`unofferedWorkspaceTabs`). */
export interface OfferedViews {
  sessionId: string
  absent: readonly WorkspaceTab[]
  unoffered: readonly WorkspaceTab[]
}

const store = createStore<OfferedViews | null>(null)

/** Set by WorkspacePanel, which works them out from git and the attachments; read by the command palette. */
export const setOfferedViews = (views: OfferedViews | null): void => store.set(views)

/** Null away from a session. */
export const useOfferedViews = (): OfferedViews | null => useStore(store, (s) => s)

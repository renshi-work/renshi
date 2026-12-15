/** The Changes feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export { changesTab, type ChangesTabContext } from './tab'
export { BranchStatus } from './BranchStatus'
export { useBranchWork, type BranchWork } from './use-branch-work'
export { useWorkspaceStatus } from './use-workspace-status'
export { STATUS_LETTER, STATUS_TONE, gitRefreshFor, sessionBranch } from './lib'
export { showLatestChanges } from './changes-view'
export { changesClient } from './client'

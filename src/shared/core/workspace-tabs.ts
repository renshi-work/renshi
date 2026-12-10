import type { WorkspaceTab } from './workspace'

/** Every workspace tab, in the order of the launcher and the + menu. */
export const WORKSPACE_TABS: WorkspaceTab[] = ['artifacts', 'captures', 'downloads', 'uploads', 'tests', 'batches', 'files', 'changes', 'notes', 'context']

export const WORKSPACE_TAB_LABELS: Record<WorkspaceTab, string> = {
  artifacts: 'Artifacts',
  captures: 'Captures',
  downloads: 'Downloads',
  uploads: 'Uploads',
  tests: 'Test Cases',
  batches: 'Test Results',
  files: 'Files',
  changes: 'Changes',
  notes: 'Notes',
  context: 'Context'
}

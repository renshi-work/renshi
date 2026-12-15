import { BookOpenIcon, CameraIcon, DiffIcon, DownloadIcon, FileTextIcon, FlaskConicalIcon, FolderIcon, ListChecksIcon, NotebookPenIcon, UploadIcon, type LucideIcon } from 'lucide-react'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import { WORKSPACE_TABS } from '../../../shared/core/workspace-tabs'
import { downloadsTab } from '../../../features/downloads/renderer'
import { testBatchesTab, testCasesTab } from '../../../features/tests/renderer'
import { uploadsTab } from '../../../features/uploads/renderer'
import { notesTab } from '../../../features/notes/renderer'
import { filesTab } from '../../../features/project-files/renderer'
import { changesTab } from '../../../features/changes/renderer'
import { artifactsTab } from '../../../features/agent-artifacts/renderer'
import { contextTab, type CoreTabContext } from './core-tabs'
import { capturesTab } from '../../../features/captures/renderer'
import { appPageTabs, appViewTabs } from '../../../features/apps/renderer'
import type { DynamicWorkspaceTabs, OfferedSession, TabSession, WorkspaceTabEntry } from './tab-entry'

/**
 * Every fixed tab of the session workspace, by id: a tab of shared/core/workspace-tabs.ts without an entry here fails
 * typecheck. A feature's entry comes from its renderer side (`features/<name>/renderer`); see ./tab-entry.ts.
 */
export const WORKSPACE_TAB_ENTRIES = {
  artifacts: artifactsTab,
  captures: capturesTab,
  downloads: downloadsTab,
  uploads: uploadsTab,
  tests: testCasesTab,
  batches: testBatchesTab,
  files: filesTab,
  changes: changesTab,
  notes: notesTab,
  context: contextTab
} satisfies { [K in WorkspaceTab]: WorkspaceTabEntry<CoreTabContext, K> }

export type { CoreTabContext }

/** Each fixed tab's icon: its pill, the launcher, the + menu. */
export const WORKSPACE_TAB_ICONS: Record<WorkspaceTab, LucideIcon> = {
  artifacts: FileTextIcon,
  captures: CameraIcon,
  downloads: DownloadIcon,
  uploads: UploadIcon,
  tests: ListChecksIcon,
  batches: FlaskConicalIcon,
  files: FolderIcon,
  changes: DiffIcon,
  notes: NotebookPenIcon,
  context: BookOpenIcon
}

/** The tabs features add while Renshi runs, after the fixed ones, in this order. */
export const DYNAMIC_WORKSPACE_TABS: DynamicWorkspaceTabs[] = [appViewTabs, appPageTabs]

/** The entry of a tab. */
export const workspaceTabEntry = (tab: WorkspaceTab): WorkspaceTabEntry<CoreTabContext> => WORKSPACE_TAB_ENTRIES[tab]

/** The entries in launcher order (shared/core/workspace-tabs.ts). */
export const WORKSPACE_TAB_LIST: WorkspaceTabEntry<CoreTabContext>[] = WORKSPACE_TABS.map(workspaceTabEntry)

/** The tabs a session does not have (`available` says no), in launcher order. */
export const absentWorkspaceTabs = (session: TabSession): WorkspaceTab[] =>
  WORKSPACE_TAB_LIST.filter((entry) => entry.available && !entry.available(session)).map((entry) => entry.id)

/** The tabs the launcher and the + menu leave out, in launcher order: those the session lacks, and those `offered` holds back. */
export const unofferedWorkspaceTabs = (session: OfferedSession): WorkspaceTab[] =>
  WORKSPACE_TAB_LIST.filter((entry) => (entry.available && !entry.available(session)) || (entry.offered && !entry.offered(session))).map((entry) => entry.id)

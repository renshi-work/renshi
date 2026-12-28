import { useMemo, useSyncExternalStore } from 'react'
import { BookOpenIcon, CameraIcon, DownloadIcon, FileTextIcon, FlaskConicalIcon, FolderIcon, GitCompareIcon, ListChecksIcon, NotebookPenIcon, UploadIcon, type LucideIcon } from 'lucide-react'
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
import type { Settings } from '../../../shared/app-settings'
import { useSettings } from '@/hooks/use-settings'
import type { DynamicWorkspaceTab, DynamicWorkspaceTabs, OfferedSession, TabSession, WorkspaceTabEntry } from './tab-entry'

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
  changes: GitCompareIcon,
  notes: NotebookPenIcon,
  context: BookOpenIcon
}

/** The tabs features add while Renshi runs, before Files in the launcher, in this order. */
const DYNAMIC_WORKSPACE_TABS: DynamicWorkspaceTabs[] = [appViewTabs, appPageTabs]

/** A session's tabs of those kinds as they are now. */
export const dynamicWorkspaceTabs = (session: { id: string; project: string; settings: Settings }): DynamicWorkspaceTab[] =>
  DYNAMIC_WORKSPACE_TABS.flatMap((kind) => kind.tabs(session))

const subscribeDynamic = (listener: () => void) => {
  const offs = DYNAMIC_WORKSPACE_TABS.map((kind) => kind.subscribe?.(listener))
  return () => offs.forEach((off) => off?.())
}
// Each kind's only grows: so does their sum, which changes when one of them does.
const dynamicVersion = () => DYNAMIC_WORKSPACE_TABS.reduce((sum, kind) => sum + (kind.version?.() ?? 0), 0)

/** `dynamicWorkspaceTabs`, followed: they change with the settings, or when their kind says so. None without a session. */
export function useDynamicWorkspaceTabs(id: string | undefined, project: string | undefined): DynamicWorkspaceTab[] {
  const settings = useSettings()
  const version = useSyncExternalStore(subscribeDynamic, dynamicVersion)
  return useMemo(() => {
    void version
    return id && project ? dynamicWorkspaceTabs({ id, project, settings }) : []
  }, [id, project, settings, version])
}

/** The entry of a tab. */
export const workspaceTabEntry = (tab: WorkspaceTab): WorkspaceTabEntry<CoreTabContext> => WORKSPACE_TAB_ENTRIES[tab]

/** The entries in launcher order (shared/core/workspace-tabs.ts). */
export const WORKSPACE_TAB_LIST: WorkspaceTabEntry<CoreTabContext>[] = WORKSPACE_TABS.map(workspaceTabEntry)

/** The tabs a session does not have (`available` says no), in launcher order. */
export const absentWorkspaceTabs = (session: TabSession): WorkspaceTab[] =>
  WORKSPACE_TAB_LIST.filter((entry) => entry.available && !entry.available(session)).map((entry) => entry.id)

/** The tabs held back only while they hold nothing: on the new session page (a draft) they show, greyed, so nothing is hidden. */
const EMPTY_UNTIL_USED: readonly WorkspaceTab[] = ['captures', 'downloads', 'uploads']

/**
 * The tabs the launcher and the + menu leave out, in launcher order: those the session lacks, and those `offered` holds
 * back. On a draft only what its place lacks (Changes outside git, the test tabs outside Playwright projects).
 */
export const unofferedWorkspaceTabs = (session: OfferedSession): WorkspaceTab[] =>
  WORKSPACE_TAB_LIST.filter(
    (entry) =>
      !(session.data.meta.draft && EMPTY_UNTIL_USED.includes(entry.id)) &&
      ((entry.available && !entry.available(session)) || (entry.offered && !entry.offered(session)))
  ).map((entry) => entry.id)

import type { Project } from '../../../shared/core/projects'
import { sessionContextDir } from '../../../shared/core/session-files'
import type { ArtifactsTabContext } from '../../../features/agent-artifacts/renderer'
import type { FilesTabContext } from '../../../features/project-files/renderer'
import type { ChangesTabContext } from '../../../features/changes/renderer'
import type { UploadsTabContext } from '../../../features/uploads/renderer'
import { ContextPanel } from '@/workspace/ContextPanel'
import type { WorkspaceTabEntry, WorkspaceTabPanelProps } from './tab-entry'

/**
 * The workspace tabs that are still core code (each moves into its feature, entry and all, in a later step of the
 * restructure plan), and what they get from WorkspacePanel on top of every tab's context.
 */
export interface CoreTabContext extends UploadsTabContext, FilesTabContext, ChangesTabContext, ArtifactsTabContext {
  project: Project | undefined
}

type Panel = WorkspaceTabPanelProps<CoreTabContext>

/** Keyed by chat: what an agent knows is its own, so another chat's never shows while the new one's is read. */
const ContextTab = ({ ctx }: Panel) => (
  <ContextPanel
    key={ctx.chat.id}
    sessionId={ctx.data.meta.id}
    chatId={ctx.chat.id}
    briefingFile={`chat-${ctx.chat.slot}.md`}
    contextDir={sessionContextDir(ctx.data.meta)}
    onOpenFile={(file) => ctx.reveal('files', { id: file })}
  />
)

type Entry<Id extends WorkspaceTabEntry['id']> = WorkspaceTabEntry<CoreTabContext, Id>

export const contextTab: Entry<'context'> = { id: 'context', column: true, Panel: ContextTab }

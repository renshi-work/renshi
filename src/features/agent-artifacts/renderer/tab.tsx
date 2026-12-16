import type { ListShape } from '@/workspace/list-tab'
import { selectItemAndFile, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { sessionArtifactsDir } from '../../../shared/core/session-files'
import type { AgentArtifact, ArtifactRef } from '../shared'
import { ArtifactsPanel, type FileLink } from './ArtifactsPanel'

/** What the Artifacts tab gets from the workspace besides every tab's context. */
export interface ArtifactsTabContext extends WorkspaceTabContext {
  /** Puts text in the chat composer and focuses it ("Draft test cases"). */
  onCompose: (text: string) => void
  /** What "Draft test cases" composes, when the active chat is offered it (a `draft-test-cases` skill, a testing profile). */
  draftCommand: string | null
  agentArtifacts: AgentArtifact[]
  /** Absolute path of the session's artifacts folder (shared/core/session-files.ts `sessionArtifactsDir`), for Copy path. */
  artifactsDir: string
  /** The agent artifacts (and their files) attached to the active chat's next message. */
  attachedRefs: ArtifactRef[]
  /** The list's place, or a lone item: one choice for Artifacts and Uploads (`listLayout`; the workspace knows its width). */
  artifactsShape: ListShape
  /** Opens the file a document links to: an artifact here (`own`), a project file in Files. */
  openFileLink: (link: FileLink) => void
}

function ArtifactsTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<ArtifactsTabContext>) {
  const meta = ctx.data.meta
  return (
    <ArtifactsPanel
      sessionId={meta.id}
      chatId={ctx.chat.id}
      artifactsDir={ctx.artifactsDir}
      artifactsPath={sessionArtifactsDir(meta)}
      artifacts={ctx.agentArtifacts}
      comments={ctx.data.comments ?? []}
      attached={ctx.attachedRefs}
      draftCommand={ctx.draftCommand}
      selected={selection.selected}
      onSelect={onSelect}
      onCompose={ctx.onCompose}
      openRequest={selection.open}
      onFileLink={ctx.openFileLink}
      shape={ctx.artifactsShape}
      narrow={ctx.narrow}
    />
  )
}

/** The Artifacts tab of the session workspace: what the session's agents wrote, always there. */
export const artifactsTab: WorkspaceTabEntry<ArtifactsTabContext, 'artifacts'> = {
  id: 'artifacts',
  Panel: ArtifactsTab,
  select: selectItemAndFile
}

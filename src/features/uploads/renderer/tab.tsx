import { useMemo } from 'react'
import type { ListShape } from '@/workspace/list-tab'
import { selectItemAndFile, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { isUpload, isUploadRef } from '../shared'
import { UploadsPanel } from './UploadsPanel'

/** What the Uploads tab gets from the workspace besides every tab's context. */
export interface UploadsTabContext extends WorkspaceTabContext {
  /** The list's place, or a lone item: one choice for Artifacts and Uploads (`listLayout`; the workspace knows its width). */
  uploadsShape: ListShape
}

/** Only what went out with a message: an upload still in a composer (or taken off one, kept for undo) is not listed. */
export function useSentUploads(attachables: ReadonlyArray<{ kind: string }>) {
  return useMemo(() => attachables.filter(isUpload).filter((u) => u.sent), [attachables])
}

function UploadsTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<UploadsTabContext>) {
  const uploads = useSentUploads(ctx.data.artifacts)
  const { attached, data } = ctx
  // The files and folders of folder uploads going out with the active chat's next message.
  const attachedRefs = useMemo(() => data.artifacts.filter(isUploadRef).filter((r) => attached.includes(r.id)), [attached, data.artifacts])
  return (
    <UploadsPanel
      sessionId={data.meta.id}
      chatId={ctx.chat.id}
      uploads={uploads}
      attached={attached}
      attachedRefs={attachedRefs}
      sent={ctx.sent}
      selected={selection.selected}
      onSelect={onSelect}
      openRequest={selection.open}
      shape={ctx.uploadsShape}
      narrow={ctx.narrow}
    />
  )
}

/** The Uploads tab of the session workspace: there once something was attached from the computer and sent. */
export const uploadsTab: WorkspaceTabEntry<UploadsTabContext, 'uploads'> = {
  id: 'uploads',
  available: ({ data }) => data.artifacts.some((a) => isUpload(a) && !!a.sent),
  Panel: UploadsTab,
  select: selectItemAndFile
}

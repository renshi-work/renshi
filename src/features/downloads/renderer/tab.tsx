import { useMemo } from 'react'
import { isDownload } from '../shared'
import { selectItem, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { DownloadsPanel } from './DownloadsPanel'

function useDownloads(ctx: WorkspaceTabContext) {
  const artifacts = ctx.data.artifacts
  return useMemo(() => artifacts.filter(isDownload), [artifacts])
}

function DownloadsTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps) {
  const downloads = useDownloads(ctx)
  return (
    <DownloadsPanel
      sessionId={ctx.data.meta.id}
      chatId={ctx.chat.id}
      downloads={downloads}
      attached={ctx.attached}
      sent={ctx.sent}
      selected={selection.selected}
      onSelect={onSelect}
    />
  )
}

/** The Downloads tab of the session workspace: always there, since any session can open a browser; offered once it holds one. */
export const downloadsTab: WorkspaceTabEntry<WorkspaceTabContext, 'downloads'> = {
  id: 'downloads',
  offered: ({ data }) => data.artifacts.some(isDownload),
  Panel: DownloadsTab,
  select: selectItem
}

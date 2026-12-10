import { useMemo } from 'react'
import { selectItem, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { isCapture } from '../shared'
import { CapturesPanel } from './CapturesPanel'

function useCaptures(ctx: WorkspaceTabContext) {
  const artifacts = ctx.data.artifacts
  return useMemo(() => artifacts.filter(isCapture), [artifacts])
}

function CapturesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps<WorkspaceTabContext>) {
  const captures = useCaptures(ctx)
  return (
    <CapturesPanel
      sessionId={ctx.data.meta.id}
      chatId={ctx.chat.id}
      artifacts={captures}
      attached={ctx.attached}
      sent={ctx.sent}
      selected={selection.selected}
      onSelect={onSelect}
    />
  )
}

/** The Captures tab of the session workspace: what the user captured in the browsers, always there; offered once it holds one. */
export const capturesTab: WorkspaceTabEntry<WorkspaceTabContext, 'captures'> = {
  id: 'captures',
  offered: ({ data }) => data.artifacts.some(isCapture),
  Panel: CapturesTab,
  select: selectItem
}

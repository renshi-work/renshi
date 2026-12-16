import { memo } from 'react'
import { Trace } from '@renshi/design/components/trace'
import { AgentNote } from '@/chat/transcript/AgentNote'
import { BrowserStepsRow } from '@/chat/transcript/BrowserStepsRow'
import { ToolCallRow, toolCopyActions } from '@/chat/transcript/ToolCallRow'
import { MessageActionMenu, copyText } from '@/chat/transcript/MessageActions'
import { SubagentRow } from '@/chat/transcript/SubagentRow'
import { Notice } from '@/chat/transcript/TranscriptItems'
import { isSubagentCall, type TimelineEntry } from '@/chat/transcript/transcript'

/** A turn's work in order: tool rows, grouped browser steps, the agent's notes and info notices. */
export const TurnTimeline = memo(function TurnTimeline({
  entries,
  cwd,
  sessionId,
  onOpenInApp
}: {
  entries: TimelineEntry[]
  cwd: string
  sessionId: string
  onOpenInApp?: (href: string) => void
}) {
  return (
    <Trace className="gap-1 py-0.5">
      {entries.map((entry) => {
        switch (entry.kind) {
          case 'tool':
            return isSubagentCall(entry.tool, entry.children) ? (
              <MessageActionMenu key={entry.id} actions={toolCopyActions(entry.tool, entry.children)}>
                <SubagentRow tool={entry.tool} calls={entry.children ?? []} cwd={cwd} sessionId={sessionId} />
              </MessageActionMenu>
            ) : (
              <ToolCallRow key={entry.id} tool={entry.tool} cwd={cwd} sessionId={sessionId} />
            )
          case 'browser-group':
            return <BrowserStepsRow key={entry.id} tools={entry.tools} cwd={cwd} sessionId={sessionId} />
          case 'note':
            return (
              <MessageActionMenu key={entry.id} actions={[{ kind: 'copy', label: 'Copy', run: () => copyText(entry.item.text) }]}>
                <AgentNote itemId={entry.item.id} text={entry.item.text} onOpenInApp={onOpenInApp} />
              </MessageActionMenu>
            )
          case 'notice':
            return <Notice key={entry.id} level={entry.item.level} text={entry.item.text} />
        }
      })}
    </Trace>
  )
})

import { useEffect, useState } from 'react'
import { BotIcon } from 'lucide-react'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@renshi/design/components/trace'
import { ToolCallRow } from '@/chat/transcript/ToolCallRow'
import { ToolPayloadBlock } from '@/chat/transcript/ToolPayloadBlock'
import { useSettings } from '@/hooks/use-settings'
import { MarkdownContent } from '@/components/MarkdownContent'
import { RoutineLinkCard } from '../../../../features/routines/renderer'
import { formatDuration, subagentLabel, subagentReport, type ToolItem } from '@/chat/transcript/transcript'
import { useRevealItem } from '@/chat/transcript/use-reveal-item'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/** Redraws every second while the subagent works. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

/**
 * A call that started a subagent: its type and task, its calls and time, and while it works the call it is on now
 * under it. Opened: its calls, then its report (the call's result without the CLI's frame), set like a note.
 */
export function SubagentRow({ tool, calls, cwd, sessionId }: { tool: ToolItem; calls: ToolItem[]; cwd: string; sessionId: string }) {
  const { expandToolCalls } = useSettings()
  const [open, setOpen] = useState(expandToolCalls)
  useRevealItem((id) => id === tool.id || calls.some((c) => c.id === id), () => setOpen(true))
  const running = tool.status === 'running'
  const now = useNow(running)
  const { type, task } = subagentLabel(tool)
  const end = running ? now : Math.max(tool.ts, ...calls.map((c) => c.ts))
  const facts = [calls.length ? `${calls.length} call${calls.length === 1 ? '' : 's'}` : '', formatDuration(end - tool.ts), tool.background ? 'background' : '']
    .filter(Boolean)
    .join(' · ')
  const current = running ? (calls.findLast((c) => c.status === 'running') ?? calls.at(-1)) : undefined
  const status = running ? 'running' : tool.status === 'error' && !tool.stopped ? 'error' : undefined
  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        <BotIcon />
      </TraceIcon>
      <TraceTitle variant="strong" className="min-w-0 shrink truncate">
        {type}
        {task && <span className="font-normal"> · {task}</span>}
      </TraceTitle>
      <TraceDescription className="shrink-0 tabular-nums">{facts}</TraceDescription>
    </TraceLine>
  )
  return (
    <TraceCollapsible open={open} onOpenChange={setOpen} {...quoteMark(tool.id, 'tool', tool.name)}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      {current && !open && (
        <div className="pl-6">
          <ToolCallRow tool={current} cwd={cwd} sessionId={sessionId} />
        </div>
      )}
      <TraceCollapsibleContent className="flex flex-col gap-2">
        {calls.length > 0 && (
          <Trace className="gap-1 pl-6">
            {calls.map((c) => (
              <ToolCallRow key={c.id} tool={c} cwd={cwd} sessionId={sessionId} />
            ))}
          </Trace>
        )}
        {tool.output &&
          (tool.status === 'error' ? (
            <ToolPayloadBlock title="Report" value={tool.output} error />
          ) : (
            <MarkdownContent text={subagentReport(tool.output)} RoutineLink={RoutineLinkCard} className="pl-6 text-foreground" />
          ))}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

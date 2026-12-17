import { useState } from 'react'
import { GlobeIcon } from 'lucide-react'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@renshi/design/components/trace'
import { ToolCallRow } from '@/chat/transcript/ToolCallRow'
import { useSettings } from '@/hooks/use-settings'
import { toolLabel, toolSummary } from '@/chat/transcript/tool-labels'
import type { ToolItem } from '@/chat/transcript/transcript'
import { useRevealItem } from '@/chat/transcript/use-reveal-item'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/** Back-to-back browser calls as one "N browser steps" row: the current step beside it while it runs, the steps inside once done. */
export function BrowserStepsRow({ tools, cwd, sessionId }: { tools: ToolItem[]; cwd: string; sessionId: string }) {
  const { expandToolCalls } = useSettings()
  const [open, setOpen] = useState(expandToolCalls)
  useRevealItem((id) => tools.some((t) => t.id === id), () => setOpen(true))
  const mark = quoteMark(tools[0]?.id ?? '', 'tool', 'browser')
  const current = tools.findLast((t) => t.status === 'running')
  const failed = tools.some((t) => t.status === 'error' && !t.stopped)
  const step = current && [toolLabel(current.name), toolSummary(current.name, current.input)].filter(Boolean).join(' ')
  const line = (
    <TraceLine status={current ? 'running' : failed ? 'error' : undefined} {...(current ? mark : {})}>
      <TraceIcon>
        <GlobeIcon />
      </TraceIcon>
      <TraceTitle variant="strong" className="shrink-0">{tools.length} browser steps</TraceTitle>
      {step && <TraceDescription className="min-w-0 shrink truncate">{step}</TraceDescription>}
    </TraceLine>
  )
  if (current) return line

  return (
    <TraceCollapsible open={open} onOpenChange={setOpen} {...mark}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace className="gap-1">
          {tools.map((t) => (
            <ToolCallRow key={t.id} tool={t} cwd={cwd} sessionId={sessionId} />
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

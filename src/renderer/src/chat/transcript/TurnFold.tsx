import { memo, useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { TraceCollapsible, TraceCollapsibleContent, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@renshi/design/components/trace'
import { TurnTimeline } from '@/chat/transcript/TurnTimeline'
import { useSettings } from '@/hooks/use-settings'
import { liveTail, turnSummary, type TimelineEntry, type Turn } from '@/chat/transcript/transcript'
import { useRevealItem } from '@/chat/transcript/use-reveal-item'

/** Folds opened or closed by hand, by turn id: they stay so when the chat is shown again. */
const openFolds = new Map<string, boolean>()

/** Whether an entry of the timeline shows the item `id` (a call, a subagent's call, a browser step, a note). */
function entryHolds(entry: TimelineEntry, id: string): boolean {
  if (entry.kind === 'tool') return entry.tool.id === id || !!entry.children?.some((c) => c.id === id)
  if (entry.kind === 'browser-group') return entry.tools.some((t) => t.id === id)
  return entry.item.id === id
}

/**
 * A turn's work as one line that opens to its timeline. Finished: "Worked for 2m 13s · 15 tool calls (2 failed)".
 * Live: "15 tool calls", with the agent's latest note and the call it is on now under it while closed (the time runs
 * on the working line below the turn).
 */
export const TurnFold = memo(function TurnFold({
  turn,
  cwd,
  sessionId,
  onOpenInApp
}: {
  turn: Turn
  cwd: string
  sessionId: string
  onOpenInApp?: (href: string) => void
}) {
  const { expandToolCalls } = useSettings()
  const [open, setOpen] = useState(() => openFolds.get(turn.id) ?? expandToolCalls)
  const { verb, duration, calls, failed } = turnSummary(turn)
  const toggle = (next: boolean) => {
    openFolds.set(turn.id, next)
    setOpen(next)
  }
  useRevealItem((id) => turn.body.some((entry) => entryHolds(entry, id)), () => toggle(true))
  const callCount = `${calls} ${calls === 1 ? 'tool call' : 'tool calls'}`

  return (
    <TraceCollapsible open={open} onOpenChange={toggle}>
      <CollapsibleTrigger className="group/turn-fold flex w-fit max-w-full min-w-0 cursor-pointer items-center rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <TraceLine className="gap-1.5">
          <TraceIcon className="-ml-0.5 transition-transform group-aria-expanded/turn-fold:rotate-90">
            <ChevronRightIcon />
          </TraceIcon>
          {turn.live ? (
            <TraceTitle variant="strong" className="shrink-0">{callCount}</TraceTitle>
          ) : (
            <>
              <TraceTitle variant="strong" className="shrink-0">
                {verb} {duration}
              </TraceTitle>
              {calls > 0 && <TraceDescription className="min-w-0 shrink truncate">· {callCount}</TraceDescription>}
            </>
          )}
          {failed > 0 && <span className="shrink-0 text-destructive">({failed} failed)</span>}
        </TraceLine>
      </CollapsibleTrigger>
      {turn.live ? (
        // Laid out as the fold's content (the classes of `TraceCollapsibleContent`'s inner div in ui/trace.tsx, which
        // the shadcn CLI owns: keep them in step); opening or closing it swaps the rows without the fold's animation,
        // which would play over the tail.
        <div className="mt-2 mb-1 ml-[calc(--spacing(2)-1px)] min-w-0 border-l pr-1 pl-4 leading-relaxed wrap-break-word text-muted-foreground">
          <TurnTimeline entries={open ? turn.body : liveTail(turn.body)} cwd={cwd} sessionId={sessionId} onOpenInApp={onOpenInApp} />
        </div>
      ) : (
        <TraceCollapsibleContent>
          <TurnTimeline entries={turn.body} cwd={cwd} sessionId={sessionId} onOpenInApp={onOpenInApp} />
        </TraceCollapsibleContent>
      )}
    </TraceCollapsible>
  )
})

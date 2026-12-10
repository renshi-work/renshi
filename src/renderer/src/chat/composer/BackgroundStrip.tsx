import { useEffect, useState } from 'react'
import { BotIcon, TerminalIcon, WorkflowIcon, type LucideIcon } from 'lucide-react'
import type { BackgroundTask } from '../../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { formatDuration, subagentLabel, type ToolItem } from '@/chat/transcript/transcript'

const ICONS: Record<BackgroundTask['kind'], LucideIcon> = { shell: TerminalIcon, agent: BotIcon, other: WorkflowIcon }

/** Redraws every second while something runs. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

interface Row {
  id: string
  icon: LucideIcon
  type?: string
  title: string
  startedAt: number
  onStop?: () => void
}

/** One slim line that only counts ("3 subagents running"); its popover lists each with its time and a Stop. */
function StripLine({ label, rows, now }: { label: string; rows: Row[]; now: number }) {
  if (!rows.length) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 self-start rounded-full px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-agent" aria-hidden />
          <span>{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="flex w-96 flex-col gap-0.5 p-1">
        {rows.map((row) => (
          <div key={row.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted">
            <row.icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              {row.type && <span className="font-medium">{row.type} · </span>}
              {row.title}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDuration(now - row.startedAt)}</span>
            {row.onStop && (
              <Button variant="ghost" size="xs" onClick={row.onStop}>
                Stop
              </Button>
            )}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * What the agent has at work besides the call it is on, as up to two slim lines above the composer that only count:
 * its subagents ("3 subagents running": those of the live turn, and those sent to the background) and the processes it
 * left running ("1 process running in the background", which stays after the turn ends). Each line's popover lists
 * them with their time and a Stop where the agent can stop one alone.
 */
export function BackgroundStrip({
  subagents,
  tasks,
  canStopTask,
  canStopSubagent,
  onStopTask,
  onStopSubagent
}: {
  /** The calls that started a subagent still at work in the foreground (`runningSubagents`). */
  subagents: ToolItem[]
  tasks: BackgroundTask[]
  /** The agent stops its background tasks one by one (Claude Code, Copilot). */
  canStopTask: boolean
  /** The agent stops a foreground subagent alone (`SUBAGENT_STOP`). */
  canStopSubagent: boolean
  onStopTask: (taskId: string) => void
  onStopSubagent: (toolUseId: string) => void
}) {
  const now = useNow(subagents.length > 0 || tasks.length > 0)
  const agents: Row[] = [
    ...subagents.map((tool) => {
      const { type, task } = subagentLabel(tool)
      return { id: tool.id, icon: BotIcon, type, title: task, startedAt: tool.ts, onStop: canStopSubagent ? () => onStopSubagent(tool.id) : undefined }
    }),
    ...tasks
      .filter((t) => t.kind === 'agent')
      .map((t) => ({ id: t.id, icon: BotIcon, title: t.description, startedAt: t.startedAt, onStop: canStopTask ? () => onStopTask(t.id) : undefined }))
  ]
  const processes: Row[] = tasks
    .filter((t) => t.kind !== 'agent')
    .map((t) => ({ id: t.id, icon: ICONS[t.kind], title: t.description, startedAt: t.startedAt, onStop: canStopTask ? () => onStopTask(t.id) : undefined }))
  if (!agents.length && !processes.length) return null
  return (
    <div className="flex flex-col gap-0.5">
      <StripLine label={`${plural(agents.length, 'subagent', 'subagents')} running`} rows={agents} now={now} />
      <StripLine label={`${plural(processes.length, 'process', 'processes')} running in the background`} rows={processes} now={now} />
    </div>
  )
}

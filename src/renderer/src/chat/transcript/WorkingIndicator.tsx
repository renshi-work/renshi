import { useEffect, useState } from 'react'
import { formatDuration } from '@/chat/transcript/transcript'
import { cn } from '@/lib/utils'

/**
 * Three dots breathing in turn, next to a label: the agent is working on its turn. With `since` (when the turn
 * started), the label reads "Working for 1m 56s", counting each second.
 */
export function WorkingIndicator({ label = 'Working', since, className }: { label?: string; since?: number; className?: string }) {
  const now = useNow(since !== undefined)
  return (
    <div role="status" className={cn('flex items-center gap-2.5 text-sm text-muted-foreground', className)}>
      <span className="flex items-center gap-1" aria-hidden>
        <span className="size-1.5 animate-dot-pulse rounded-full bg-current" />
        <span className="size-1.5 animate-dot-pulse rounded-full bg-current delay-150" />
        <span className="size-1.5 animate-dot-pulse rounded-full bg-current delay-300" />
      </span>
      <span className="tabular-nums">
        {label}
        {/* Not announced: the status region would read it out every second. */}
        {since !== undefined && <span aria-hidden> for {formatDuration(now - since)}</span>}
      </span>
    </div>
  )
}

/** The time, once a second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return now
}

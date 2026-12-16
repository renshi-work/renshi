import { cn } from '@/lib/utils'
import type { PillDot } from '@/workspace/pills'

/** Each dot's colour (pulsing while something is at work) and what it says, on a pill, the toggle and the full screen's exit button. */
export const DOTS: Record<NonNullable<PillDot>, { className: string; label: string }> = {
  waiting: { className: 'bg-warning', label: 'waiting for an approval' },
  working: { className: 'animate-pulse bg-agent', label: 'working' },
  new: { className: 'bg-info', label: 'something new' },
  unsaved: { className: 'bg-foreground', label: 'unsaved changes' },
  running: { className: 'bg-success', label: 'something running in a shell' }
}

/** A pill's dot (`DOTS`); its words go in the pill's or the button's accessible name. */
export function Dot({ dot, className }: { dot: NonNullable<PillDot>; className?: string }) {
  return <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOTS[dot].className, className)} />
}

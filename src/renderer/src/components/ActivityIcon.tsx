import type { Activity } from '../../../shared/chats'
import { Spinner } from '@renshi/design/components/spinner'
import { ACTIVITY_LABELS } from '@/lib/activity'
import { cn } from '@/lib/utils'

const DISC = <circle cx="12" cy="12" r="12" />

/** Each state's shape (a disc, or a shield for an approval) and the glyph drawn on it, on a 24 px grid. */
const SHAPES: Record<Exclude<Activity, 'working' | 'none'>, { fill: string; glyph: string; shape: React.ReactNode; mark: React.ReactNode }> = {
  waiting: {
    fill: 'fill-warning animate-pulse',
    glyph: 'stroke-warning-foreground fill-warning-foreground',
    shape: <path d="M12 .5 2.5 4v7.5c0 5.6 3.9 10 9.5 12 5.6-2 9.5-6.4 9.5-12V4Z" />,
    mark: (
      <>
        <circle stroke="none" cx="12" cy="9.5" r="2.6" />
        <path fill="none" d="M12 11v5.5" />
      </>
    )
  },
  question: {
    fill: 'fill-warning animate-pulse',
    glyph: 'stroke-warning-foreground fill-warning-foreground',
    shape: DISC,
    mark: (
      <>
        <path fill="none" d="M9.1 9.3a3 3 0 1 1 4.4 2.6c-1 .55-1.5 1.1-1.5 2.1" />
        <circle stroke="none" cx="12" cy="18" r="1.75" />
      </>
    )
  },
  error: {
    fill: 'fill-destructive',
    glyph: 'stroke-destructive-foreground fill-destructive-foreground',
    shape: DISC,
    mark: (
      <>
        <path fill="none" d="M12 6.5v6.8" />
        <circle stroke="none" cx="12" cy="17.8" r="1.75" />
      </>
    )
  },
  finished: {
    fill: 'fill-success',
    glyph: 'stroke-success-foreground',
    shape: DISC,
    mark: <path fill="none" d="M7 12.4l3.3 3.3L17.2 8.6" />
  }
}

/**
 * A chat's or a session's state as a pictogram: a spinner while an agent works, else a shield (waiting for an
 * approval) or a disc with ? (waiting for an answer), ! (stopped with an error) or ✓ (finished, not viewed yet).
 * Nothing at rest. `label` adds the state's words (`ACTIVITY_LABELS`) for screen readers; leave it off where the
 * caller words it itself (a row's title).
 */
export function ActivityIcon({ activity, label, className }: { activity: Activity; label?: boolean; className?: string }) {
  if (activity === 'none') return null
  const words = label && <span className="sr-only">{ACTIVITY_LABELS[activity]}</span>
  if (activity === 'working')
    return (
      <>
        <Spinner role={undefined} aria-label={undefined} aria-hidden className={cn('size-3 text-muted-foreground', className)} />
        {words}
      </>
    )
  const { fill, glyph, shape, mark } = SHAPES[activity]
  return (
    <>
      <svg aria-hidden viewBox="0 0 24 24" className={cn('size-3 shrink-0', fill, className)}>
        {shape}
        <g className={glyph} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          {mark}
        </g>
      </svg>
      {words}
    </>
  )
}

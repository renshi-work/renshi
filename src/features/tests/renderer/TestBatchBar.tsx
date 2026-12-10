import type { TestBatch, TestRunStatus } from '../shared'
import { RUN_STATUS_LABELS, runCounts } from './lib'
import { cn } from '@/lib/utils'

/** Segments in drawing order, each with its color. Queued and never-run tests share the muted track. */
const SEGMENTS: { status: TestRunStatus; tone: string }[] = [
  { status: 'failed', tone: 'bg-destructive' },
  { status: 'flaky', tone: 'bg-warning' },
  { status: 'passed', tone: 'bg-success' },
  { status: 'skipped', tone: 'bg-muted-foreground/40' },
  { status: 'running', tone: 'bg-primary/60 animate-pulse' }
]

/**
 * The verdicts of a batch as one thin bar, failures first: a batch's shape at a glance, in the list
 * and over the detail. Tests still queued leave the track empty.
 */
export function TestBatchBar({ batch, className }: { batch: TestBatch; className?: string }) {
  const counts = runCounts(batch)
  const total = batch.runs.length
  const parts = SEGMENTS.filter((s) => counts[s.status] > 0)
  const label = parts.map((s) => `${counts[s.status]} ${RUN_STATUS_LABELS[s.status].toLowerCase()}`).join(', ') || 'No results yet'
  return (
    <div role="img" aria-label={label} title={label} className={cn('flex h-1 w-full overflow-hidden rounded-full bg-muted', className)}>
      {total > 0 &&
        parts.map((s) => (
          <span key={s.status} className={cn('h-full transition-all', s.tone)} style={{ flexGrow: counts[s.status], flexBasis: 0 }} />
        ))}
    </div>
  )
}

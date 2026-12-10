import { CircleCheckIcon, CircleXIcon } from 'lucide-react'
import type { FindingCounts } from '../shared'
import { cn } from '@/lib/utils'

/** Passed checks and problems (failed checks + bugs), like a diff stat. */
export function FindingStat({ meta, className }: { meta: { counts?: FindingCounts }; className?: string }) {
  const c = meta.counts
  if (!c) return null
  const problems = c.failed + c.bugs
  if (!c.passed && !problems) return null
  const title = [
    `${c.passed} passed`,
    `${c.failed} failed`,
    c.blocked && `${c.blocked} blocked`,
    `${c.bugs} bug${c.bugs === 1 ? '' : 's'}`
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <span className={cn('flex items-center gap-1.5 font-mono text-xs tabular-nums', className)} title={title}>
      {c.passed > 0 && (
        <span className="flex items-center gap-0.5 text-success">
          <CircleCheckIcon className="size-3" />
          {c.passed}
        </span>
      )}
      {problems > 0 && (
        <span className="flex items-center gap-0.5 text-destructive">
          <CircleXIcon className="size-3" />
          {problems}
        </span>
      )}
    </span>
  )
}

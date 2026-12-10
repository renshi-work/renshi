import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, CircleMinusIcon, CircleSlashIcon, CircleXIcon } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { TestRunStatus } from '../shared'
import { Spinner } from '@renshi/design/components/spinner'
import { RUN_STATUS_LABELS } from './lib'
import { cn } from '@/lib/utils'

const ICONS: Record<Exclude<TestRunStatus, 'running'>, { icon: LucideIcon; tone: string }> = {
  pending: { icon: CircleDashedIcon, tone: 'text-muted-foreground' },
  passed: { icon: CircleCheckIcon, tone: 'text-success' },
  failed: { icon: CircleXIcon, tone: 'text-destructive' },
  flaky: { icon: CircleAlertIcon, tone: 'text-warning' },
  skipped: { icon: CircleMinusIcon, tone: 'text-muted-foreground' },
  'did-not-run': { icon: CircleSlashIcon, tone: 'text-muted-foreground' }
}

/** The verdict of a test case in a batch, as a small colored icon (a spinner while it runs). */
export function TestStatusIcon({ status, className }: { status: TestRunStatus; className?: string }) {
  const label = RUN_STATUS_LABELS[status]
  if (status === 'running') return <Spinner aria-label={label} className={cn('size-3.5 shrink-0 text-primary', className)} />
  const { icon: Icon, tone } = ICONS[status]
  return <Icon aria-label={label} className={cn('size-3.5 shrink-0', tone, className)} />
}

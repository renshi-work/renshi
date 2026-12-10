import type { AppInstallStatus } from '../../shared'
import { cn } from '@/lib/utils'

/** Under the title of an installed app being changed: whether the changes work with the data already on this computer. */
export function AppDataLine({ data }: { data: NonNullable<AppInstallStatus['data']> }) {
  const line = {
    works: 'Works with your installed data',
    unchecked: 'Not checked with your data yet',
    fails: `Does not work with the data of ${data.state === 'fails' ? data.installation : ''}`
  }[data.state]
  const dot = { works: 'bg-success', unchecked: 'bg-muted-foreground', fails: 'bg-warning' }[data.state]
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', dot)} />
      <span className="truncate">{line}</span>
    </span>
  )
}

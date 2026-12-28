import { DownloadIcon } from 'lucide-react'
import { Progress } from '@renshi/design/components/progress'
import { cn } from '@/lib/utils'
import type { SendWait } from '@/chat/composer/send-wait'

/** Above a draft's message box while its Send waits for a download of its browsers (`sendWait`): what, how far. */
export function SendWaitRow({ wait }: { wait: SendWait }) {
  return (
    <div role="status" className="flex h-8 shrink-0 items-center gap-2 rounded-lg border bg-accent px-3 text-xs text-accent-foreground">
      <DownloadIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{wait.text}</span>
      <span className="shrink-0 text-muted-foreground tabular-nums">{wait.amount}</span>
      <Progress value={wait.value ?? 100} aria-hidden className={cn('w-14 shrink-0', wait.value === null && 'animate-pulse')} />
    </div>
  )
}

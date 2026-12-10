import { cn } from '@/lib/utils'

/**
 * Whether a thing is set up (an agent connected, git found; `warning`: an app's key was refused); a chat's or
 * session's state is `ActivityIcon`.
 */
export type DotStatus = 'ok' | 'warning' | 'error' | 'off'

const TONE: Record<DotStatus, string> = {
  ok: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-destructive',
  off: 'bg-muted-foreground/40'
}

export function StatusDot({ status, className, title }: { status: DotStatus; className?: string; title?: string }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', TONE[status], className)} title={title} />
}

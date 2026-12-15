import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one-line bar under a file's header: the state it is in (StateStrip) or a version being viewed. One message at a
 * time, its actions, nothing modal. Agent-related bars carry a 2 px orange left edge.
 */
export function StatusBar({ tone = 'neutral', icon, children, actions }: { tone?: 'neutral' | 'agent' | 'error'; icon?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div
      role="status"
      className={cn('flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-y bg-muted/30 py-1 pr-3 pl-4 text-xs', tone === 'agent' && 'border-l-2 border-l-agent')}
    >
      {/* On a narrow page the actions go under the message before it is cut. */}
      <span className="flex max-w-full min-w-0 shrink grow basis-auto items-center gap-2">
        {icon && (
          <span
            className={cn(
              'flex shrink-0 items-center [&_svg]:size-3.5',
              tone === 'agent' ? 'text-agent-text' : tone === 'error' ? 'text-destructive' : 'text-muted-foreground'
            )}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{children}</span>
      </span>
      {actions && <span className="flex shrink-0 items-center gap-1">{actions}</span>}
    </div>
  )
}

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one-line bar under a document's header: the agent is writing, a conflict, "changes since",
 * or a version being viewed. One message at a time, one or two actions, nothing modal. Agent-related
 * bars carry a 2 px orange left edge.
 */
export function ArtifactStatusBar({
  tone = 'neutral',
  icon,
  children,
  actions
}: {
  tone?: 'neutral' | 'agent'
  icon?: ReactNode
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex min-h-9 items-center gap-2 border-b bg-muted/30 px-4 py-1.5 text-xs text-muted-foreground',
        tone === 'agent' && 'border-l-2 border-l-agent'
      )}
    >
      {icon && <span className="flex shrink-0 items-center text-muted-foreground [&_svg]:size-3.5">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {actions && <span className="flex shrink-0 items-center gap-1">{actions}</span>}
    </div>
  )
}

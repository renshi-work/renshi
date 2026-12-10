import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** What the dot says: something to see (`count`), or something to fix (`warning`, which wins when both hold). */
export type IconDotTone = 'count' | 'warning'

const TONE: Record<IconDotTone, string> = {
  count: 'bg-primary',
  warning: 'bg-warning'
}

/**
 * An icon of the sidebar's views row with, when there is a `tone`, an 8 px dot on the icon's own top-right corner. The
 * number itself is in the button's accessible name, not drawn. Inside a ghost `Button` (its `group/button`) the dot's
 * 2 px ring looks cut out of the button: the ring is the sidebar's colour, and the ring offset over it is the button's
 * own tint (none at rest, the hover's, the on-screen one).
 */
export function IconDot({ tone, children }: { tone?: IconDotTone; children: ReactNode }) {
  return (
    <span className="relative flex shrink-0">
      {children}
      {tone && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full ring-0 ring-sidebar ring-offset-2 ring-offset-transparent',
            'group-hover/button:ring-offset-foreground/8 group-aria-[current=page]/button:ring-offset-foreground/12',
            TONE[tone]
          )}
        />
      )}
    </span>
  )
}

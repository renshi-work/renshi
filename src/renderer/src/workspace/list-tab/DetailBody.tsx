import type { ReactNode } from 'react'
import { ScrollArea } from '@renshi/design/components/scroll-area'

/** The scrolling column under a DetailHeader: an action's error first, then the item's sections. */
export function DetailBody({ error, children }: { error?: string; children: ReactNode }) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      {/* No intrinsic width (see ListDetail): long URLs and code wrap instead of widening the column. */}
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-3 contain-inline-size">
        {error && <p className="px-1.5 text-xs wrap-break-word text-destructive">{error}</p>}
        {children}
      </div>
    </ScrollArea>
  )
}

import type { CSSProperties } from 'react'
import { MousePointer2Icon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { FrameHighlight } from '../../shared/frame'

const ROWS = [
  { title: 'w-28', hovered: false },
  { title: 'w-40', hovered: true },
  { title: 'w-24', hovered: false }
]

/**
 * A picture of the highlight: a sample list and a card marked as `draggable()` marks items, drawn by the rule app pages
 * use (globals.css) with the chosen colour and style. Its middle row is shown under a pointer. Not focusable, hidden from
 * screen readers.
 */
export function ItemHighlightMiniature({ look }: { look: FrameHighlight }) {
  const vars = { '--renshi-mark': look.fill, '--renshi-mark-line': look.line } as CSSProperties
  return (
    <div
      aria-hidden
      inert
      data-renshi-highlight={look.mode}
      data-renshi-highlight-style={look.style}
      style={vars}
      className="pointer-events-none flex items-center justify-center gap-5 rounded-xl border bg-muted/50 px-6 py-5"
    >
      <div className="flex w-72 flex-col overflow-hidden rounded-lg border bg-background">
        {ROWS.map((row, i) => (
          <div
            key={i}
            data-renshi-item=""
            data-renshi-item-hover={row.hovered ? '' : undefined}
            className={cn('relative flex h-7 items-center gap-3 px-3', i < ROWS.length - 1 && 'border-b')}
          >
            <span className="size-2.5 shrink-0 rounded-full border border-muted-foreground/60" />
            <span className={cn('h-1.5 rounded-full bg-muted-foreground/25', row.title)} />
            <span className="ml-auto h-1.5 w-7 rounded-full bg-muted-foreground/25" />
            {row.hovered && <MousePointer2Icon className="absolute top-3 left-48 size-4 fill-foreground text-background" />}
          </div>
        ))}
      </div>
      <div data-renshi-item="" className="flex w-32 flex-col gap-2 rounded-lg border bg-background p-3">
        <span className="h-1.5 w-11 rounded-full bg-muted-foreground/25" />
        <span className="h-1.5 w-24 rounded-full bg-muted-foreground/25" />
        <span className="h-1.5 w-16 rounded-full bg-muted-foreground/25" />
      </div>
    </div>
  )
}

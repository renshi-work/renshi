import { useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { cn } from '@/lib/utils'

/** How long the pointer rests on cut text before the whole of it shows: longer than a button's name, it is read, not found. */
const CUT_TEXT_DELAY_MS = 1000

/** How many lines the text may take before it is cut. */
export type CutTextLines = 1 | 2 | 3

/** Static class names, so Tailwind sees them: one line is cut at its end, more wrap (long words too) and cut on the last. */
const CLAMP: Record<CutTextLines, string> = {
  1: 'truncate',
  2: 'line-clamp-2 wrap-break-word',
  3: 'line-clamp-3 wrap-break-word'
}

/** Whether the text is cut: wider than its box on one line, taller on more. */
export function isCut(element: HTMLElement, lines: CutTextLines): boolean {
  return lines === 1 ? element.scrollWidth > element.clientWidth : element.scrollHeight > element.clientHeight
}

/**
 * Text on one line (or up to `lines`, wrapping), cut with "…" when it does not fit; while it is cut, resting the pointer
 * on it for a second shows the whole of it. It shrinks in a flex row. `className`: its size and colour.
 */
export function CutText({ text, lines = 1, className }: { text: string; lines?: CutTextLines; className?: string }) {
  const element = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <Tooltip open={open} delayDuration={CUT_TEXT_DELAY_MS} onOpenChange={(next) => setOpen(next && !!element.current && isCut(element.current, lines))}>
      <TooltipTrigger asChild>
        <span ref={element} className={cn('min-w-0', CLAMP[lines], className)}>
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-80">
        {text}
      </TooltipContent>
    </Tooltip>
  )
}

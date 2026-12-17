import { useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { cn } from '@/lib/utils'

/** How long the pointer rests on cut text before the whole of it shows: longer than a button's name, it is read, not found. */
const CUT_TEXT_DELAY_MS = 1000

/**
 * Text on one line, cut with "…" when it does not fit; while it is cut, resting the pointer on it for a second shows the
 * whole of it. It shrinks in a flex row. `className`: its size and colour.
 */
export function CutText({ text, className }: { text: string; className?: string }) {
  const element = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <Tooltip
      open={open}
      delayDuration={CUT_TEXT_DELAY_MS}
      onOpenChange={(next) => setOpen(next && !!element.current && element.current.scrollWidth > element.current.clientWidth)}
    >
      <TooltipTrigger asChild>
        <span ref={element} className={cn('min-w-0 truncate', className)}>
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-80">
        {text}
      </TooltipContent>
    </Tooltip>
  )
}

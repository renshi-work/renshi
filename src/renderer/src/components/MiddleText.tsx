import { useRef, useState, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { middleSplit } from '@/lib/middle'
import { cn } from '@/lib/utils'

/** Whether what `MiddleText` shows under `element` is cut. */
export const isCut = (element: Element | null | undefined): boolean => {
  const head = element?.querySelector('[data-middle-head]')
  return !!head && head.scrollWidth > head.clientWidth
}

/**
 * A name or a path on one line that gives way in its middle, so that its end shows too ("an-extremely-lo…n.test.tsx").
 * `tail`: the characters its end has at least (`middleSplit`). `tooltip`: shown while it is cut, or `always`. It shrinks in a flex row.
 */
export function MiddleText({ text, tail, tooltip, always, className }: { text: string; tail?: number; tooltip?: ReactNode; always?: boolean; className?: string }) {
  const element = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [head, end] = middleSplit(text, tail)
  const shown = (
    <span ref={element} data-middle="" className={cn('flex min-w-0', className)}>
      {/* One word for a screen reader, not two. */}
      {end && <span className="sr-only">{text}</span>}
      <span data-middle-head="" aria-hidden={!!end || undefined} className="truncate">
        {head}
      </span>
      {end && (
        <span aria-hidden className="shrink-0 whitespace-pre">
          {end}
        </span>
      )}
    </span>
  )
  if (!tooltip) return shown
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && (always || isCut(element.current)))}>
      <TooltipTrigger asChild>{shown}</TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-96 break-all">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

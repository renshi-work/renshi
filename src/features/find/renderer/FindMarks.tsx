import { useEffect, useState } from 'react'
import type { FindResult, FindTarget } from './find'
import { cn } from '@/lib/utils'

/**
 * The find row's marks along the scrollbar: a tick for every match and a stronger one for the current match, so
 * the spread of a term over a long page shows at a glance. Over the scroller's right edge (its parent must be
 * `relative`), never in the way of the pointer; measured again when the matches change or the page reflows.
 */
export function FindMarks({ target, scroller, result }: { target: FindTarget; scroller: HTMLElement | null; result: FindResult | null }) {
  const [marks, setMarks] = useState<{ at: number; current: boolean }[]>([])
  useEffect(() => {
    if (!scroller) return
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setMarks(target.marks()))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [target, scroller, result])

  if (!scroller || marks.length === 0) return null
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-2">
      {marks.map((m, i) => (
        <i
          key={i}
          className={cn('absolute right-0', m.current ? 'h-0.75 w-2 bg-find' : 'h-0.5 w-1 bg-find/60')}
          style={{ top: `${Math.min(Math.max(m.at, 0), 1) * 100}%` }}
        />
      ))}
    </div>
  )
}

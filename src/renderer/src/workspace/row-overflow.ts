import { useLayoutEffect, useRef, useState } from 'react'

/** What the bar draws of a row of tabs that scrolls sideways: the All tabs button, and the sides that fade (they have more). */
export interface RowOverflow {
  overflows: boolean
  before: boolean
  after: boolean
}

const FITS: RowOverflow = { overflows: false, before: false, after: false }

/** Sizes are read in whole pixels: one over is a rounding. */
const ROUNDING = 1

/**
 * Whether a row of tabs overflows, and on which sides. The All tabs button takes its room from the row, so once it is
 * drawn (`drawn`) the question is whether the tabs would fit without it: they do when no more than `room` is out of
 * view, the pixels the row gets back for sure when the button goes. Asked the other way round, a row a few pixels too
 * narrow would lose its button, fit, overflow again and so on.
 */
export function rowOverflow(
  row: { scrollLeft: number; scrollWidth: number; clientWidth: number },
  { drawn, room }: { drawn: boolean; room: number }
): RowOverflow {
  const outOfView = row.scrollWidth - row.clientWidth
  if (outOfView <= (drawn ? room : ROUNDING)) return FITS
  return { overflows: true, before: row.scrollLeft > ROUNDING, after: row.scrollLeft < outOfView - ROUNDING }
}

/**
 * `rowOverflow` of a scroller, kept current as it scrolls, as it is resized and as its tabs (its one child, as wide as
 * they are) come, go or change width. Renders again only when the answer changes.
 */
export function useRowOverflow(row: HTMLElement | null, room: number): RowOverflow {
  const [state, setState] = useState(FITS)
  // What is on screen now: a measure may come between a new answer and its render.
  const drawn = useRef(false)
  useLayoutEffect(() => {
    drawn.current = state.overflows
  }, [state.overflows])
  useLayoutEffect(() => {
    if (!row) return
    const update = () => {
      const next = rowOverflow(row, { drawn: drawn.current, room })
      setState((s) => (s.overflows === next.overflows && s.before === next.before && s.after === next.after ? s : next))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(row)
    if (row.firstElementChild) observer.observe(row.firstElementChild)
    row.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      row.removeEventListener('scroll', update)
    }
  }, [row, room])
  return state
}

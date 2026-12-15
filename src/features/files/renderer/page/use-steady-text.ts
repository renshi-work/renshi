import { useEffect, type RefObject } from 'react'
import type { ViewHandle } from './view-props'

/**
 * A strip that comes or goes above the text does not move it: the text scrolls by as much as its pane moved. Where that
 * cannot be (the top of the file), or would hide the line being typed, the caret stays in view.
 */
export function useSteadyText(pane: RefObject<HTMLElement | null>, handle: ViewHandle | null) {
  useEffect(() => {
    const element = pane.current
    if (!element || !handle) return
    const { scroller } = handle
    let top = element.getBoundingClientRect().top
    // It runs before the window draws, so the text is never seen elsewhere.
    const observer = new ResizeObserver(() => {
      const now = element.getBoundingClientRect().top
      if (now === top) return
      scroller.scrollTop += now - top
      // One that goes only makes room.
      const came = now > top
      top = now
      if (came && scroller.contains(document.activeElement)) handle.showCaret()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [pane, handle])
}

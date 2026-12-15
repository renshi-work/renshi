import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { coveredTop } from './find'

/** How long the text takes to make room when Find opens at the very top of a document. */
const SLIDE_MS = 150

/**
 * Sets the blank band above a scroller's first line. Scrolled, the text stays where it is on screen (the band comes
 * and goes out of sight); at the very top it moves by the band's height.
 */
export function setRoom(scroller: HTMLElement, height: number) {
  const before = coveredTop(scroller)
  if (height === before) return
  const at = scroller.scrollTop
  const own = parseFloat(getComputedStyle(scroller).paddingTop) - before
  scroller.style.paddingTop = height ? `${own + height}px` : ''
  scroller.style.scrollPaddingTop = height ? `${height}px` : ''
  if (at > 0) scroller.scrollTop = at + height - before
}

/**
 * Room for the find widget at the top of the document it floats over, while it is open: a band of the widget's height,
 * so the title is never covered. `rows` is the widget's number of rows (0 when closed). The band is in place before the
 * search measures the page; call this hook after the search's own effect, so the slide starts after it.
 */
export function useFindRoom(scroller: HTMLElement | null, widget: RefObject<HTMLElement | null>, rows: 0 | 1 | 2) {
  const slide = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    if (!scroller) return
    // Its padding is read below: not halfway through the slide.
    slide.current?.cancel()
    const el = widget.current
    // The widget and the gap above it.
    setRoom(scroller, rows && el ? el.offsetTop + el.offsetHeight : 0)
  }, [scroller, widget, rows])
  useLayoutEffect(() => {
    if (!scroller) return
    return () => {
      slide.current?.cancel()
      setRoom(scroller, 0)
    }
  }, [scroller])

  const open = rows > 0
  useEffect(() => {
    // Not when the search went to a match further down: the text is already in place there.
    if (!scroller || !open || scroller.scrollTop > 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const to = parseFloat(getComputedStyle(scroller).paddingTop)
    const from = to - coveredTop(scroller)
    slide.current = scroller.animate([{ paddingTop: `${from}px` }, { paddingTop: `${to}px` }], { duration: SLIDE_MS, easing: 'ease-out' })
  }, [scroller, open])
}

/** Where the find widget ends, from the top of the document's pane: under its callout while a message shows. */
export function findBottom(widget: HTMLElement, callout: HTMLElement | null): number {
  // The callout's offset is from inside the widget's border; hidden, it has no height.
  if (callout?.offsetHeight) return widget.offsetTop + widget.clientTop + callout.offsetTop + callout.offsetHeight
  return widget.offsetTop + widget.offsetHeight
}

/** `findBottom`, followed as Replace unfolds, a message shows or wraps; 0 while closed. */
export function useFindBottom(widget: RefObject<HTMLElement | null>, callout: RefObject<HTMLElement | null>, open: boolean): number {
  const [bottom, setBottom] = useState(0)
  useEffect(() => {
    const el = widget.current
    if (!open || !el) return
    const observer = new ResizeObserver(() => setBottom(findBottom(el, callout.current)))
    observer.observe(el)
    if (callout.current) observer.observe(callout.current)
    return () => observer.disconnect()
  }, [widget, callout, open])
  return open ? bottom : 0
}

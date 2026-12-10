import { useEffect, useState, type RefObject } from 'react'

/**
 * The rendered width of an element, kept current through a ResizeObserver.
 * Returns 0 until the element has been measured; layout decisions should treat
 * that as "unknown" (not "narrow").
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setWidth(el.getBoundingClientRect().width)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * Whether an element is narrower than `limit` px: false until measured. Renders again only when
 * that answer changes, not on every pixel of a resize.
 */
export function useElementBelow(ref: RefObject<HTMLElement | null>, limit: number): boolean {
  const [below, setBelow] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const width = el.getBoundingClientRect().width
      setBelow(width > 0 && width < limit)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, limit])
  return below
}

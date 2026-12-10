import { useRef, type PointerEvent } from 'react'
import type { ScreenshotMark } from '../shared'
import { ScreenshotMarkLayer } from './ScreenshotMarkLayer'

/** The minimap is at most this wide (CSS pixels), and fits the height it is given. */
const MINIMAP_WIDTH = 80

/**
 * A whole-page screenshot in small, with its marks and the part on screen. Pressing or dragging on it scrolls
 * there (`onScrollTo` takes the fraction of the page's height to centre).
 */
export function ScreenshotMinimap({
  image,
  width,
  height,
  marks,
  unit,
  maxHeight,
  view,
  onScrollTo
}: {
  image: string
  width: number
  height: number
  marks: ScreenshotMark[]
  unit: number
  maxHeight: number
  /** The part on screen, as fractions of the page's height. */
  view: { top: number; height: number }
  onScrollTo: (fraction: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const fit = Math.min(MINIMAP_WIDTH / width, Math.max(0, maxHeight) / height)
  const scrollTo = (e: PointerEvent<HTMLDivElement>) => {
    const r = box.current?.getBoundingClientRect()
    if (r?.height) onScrollTo(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)))
  }

  return (
    <div
      ref={box}
      aria-hidden="true"
      className="relative shrink-0 cursor-pointer touch-none overflow-hidden rounded-sm border"
      style={{ width: width * fit, height: height * fit }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        scrollTo(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) scrollTo(e)
      }}
    >
      <ScreenshotMarkLayer image={image} width={width} height={height} marks={marks} unit={unit} className="absolute inset-0 size-full" />
      <div
        className="absolute inset-x-0 rounded-xs border-2 border-primary bg-primary/15"
        style={{ top: `${view.top * 100}%`, height: `${view.height * 100}%` }}
      />
    </div>
  )
}

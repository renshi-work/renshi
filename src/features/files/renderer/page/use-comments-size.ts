import { useRef, useState } from 'react'
import { usePanelRef, type LayoutChangedMeta, type PanelSize } from 'react-resizable-panels'

/** The panel's width beside the text once the user dragged it, in px. */
const WIDTH_KEY = 'renshi:comments-width'
/** Its height under the text once dragged, in % of the pane. */
const HEIGHT_KEY = 'renshi:comments-height'

export const WIDTH = { default: 320, min: 280, max: 480 }
/** In % of the pane; the panel is also never under `HEIGHT_MIN_PX`. */
export const HEIGHT = { default: 40, min: 10, max: 60 }
const HEIGHT_MIN_PX = 160
/** What the text keeps beside the panel. */
export const TEXT_MIN = 320

function parse(raw: string | null, { default: fallback, min, max }: { default: number; min: number; max: number }): number {
  const value = raw === null || raw.trim() === '' ? NaN : Number(raw)
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

/** A saved width, kept between 280 and 480 px; 320 when there is none or it is not a number. */
export const parseWidth = (raw: string | null): number => parse(raw, WIDTH)

/** A saved height, kept at most 60% of the pane; 40% when there is none or it is not a number. */
export const parseHeight = (raw: string | null): number => parse(raw, HEIGHT)

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

/**
 * The Comments panel's size beside (px) or under (% of the pane) the text: the props of its `ResizablePanel`, what its
 * group calls once a layout changed (only a drag of the user's is saved, not a squeeze from a narrower pane) and the
 * handle's double-click (back to the default, the saved size forgotten).
 */
export function useCommentsSize(beside: boolean) {
  const panelRef = usePanelRef()
  // Read once: a size matters only as the panel comes, which a drag or a reset keeps up to date.
  const [saved, setSaved] = useState(() => ({ width: parseWidth(read(WIDTH_KEY)), height: parseHeight(read(HEIGHT_KEY)) }))
  const size = useRef<PanelSize | null>(null)

  const panel = {
    panelRef,
    onResize: (now: PanelSize) => void (size.current = now),
    ...(beside
      ? { defaultSize: saved.width, minSize: WIDTH.min, maxSize: WIDTH.max, groupResizeBehavior: 'preserve-pixel-size' as const }
      : { defaultSize: `${saved.height}%`, minSize: HEIGHT_MIN_PX, maxSize: `${HEIGHT.max}%` })
  }
  const onLayoutChanged = (_: unknown, info: LayoutChangedMeta) => {
    const now = size.current
    if (!info.isUserInteraction || !now) return
    if (beside) {
      const width = Math.round(now.inPixels)
      write(WIDTH_KEY, String(width))
      setSaved((was) => ({ ...was, width }))
    } else {
      const height = Math.round(now.asPercentage * 10) / 10
      write(HEIGHT_KEY, String(height))
      setSaved((was) => ({ ...was, height }))
    }
  }
  const reset = () => {
    if (beside) {
      write(WIDTH_KEY, null)
      setSaved((was) => ({ ...was, width: WIDTH.default }))
      panelRef.current?.resize(WIDTH.default)
    } else {
      write(HEIGHT_KEY, null)
      setSaved((was) => ({ ...was, height: HEIGHT.default }))
      panelRef.current?.resize(`${HEIGHT.default}%`)
    }
  }
  return { panel, onLayoutChanged, reset }
}

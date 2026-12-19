import type { FrameGeometry } from '../shared/frame'

/**
 * Where an app's frame and its page box go (docs/adr/0007, geometry G1), as pure functions of rectangles: the parent
 * (`renderer/host/AppFrame.tsx`) places the iframe `I` in the page's place `P`, the frame (`page-box.ts`) places the page
 * box `B` in its viewport, which is always the window's size.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** A rectangle's distances to the window's edges. */
export interface Edges {
  top: number
  right: number
  bottom: number
  left: number
}

export interface Size {
  width: number
  height: number
}

/** Under Renshi's own overlays (50 and up), over everything else of Renshi's. */
export const LIFTED_Z = '49'

/** Room kept around an overlay when the frame is lifted: its shadow shows, outside its box. */
export const OVERLAY_PAD = 12

export const edgesOf = (place: Rect, win: Size): Edges => ({
  top: place.y,
  right: win.width - place.x - place.width,
  bottom: win.height - place.y - place.height,
  left: place.x
})

/**
 * The iframe in its place: absolutely inside `P`, pulled out by P's distances to the window's edges, so its viewport is
 * the window. An iframe is a replaced element: its width and height are set, never only its edges. `parity` alternates
 * the height by a pixel, so each re-sync changes the frame's size and the frame lays out in the same displayed frame.
 * `tall`: inside a Renshi scroller the frame is window-wide and as tall as the page's content.
 */
export function attachedStyle(e: Edges, parity: 0 | 1, tall?: number): Record<string, string> {
  return {
    position: 'absolute',
    left: `${-e.left}px`,
    top: tall === undefined ? `${-e.top}px` : '0px',
    width: `calc(100% + ${e.left + e.right}px)`,
    height: tall === undefined ? `calc(100% + ${e.top + e.bottom + parity}px)` : `${tall}px`,
    zIndex: '',
    clipPath: '',
    transform: ''
  }
}

/** The page box for an attached frame: on P. */
export function attachedGeometry(e: Edges, win: Size, parity: 0 | 1, tall?: number): FrameGeometry {
  return tall === undefined
    ? { page: [e.top, e.right, e.bottom + parity, e.left], size: [win.width, win.height + parity], clip: null }
    : { page: [0, e.right, null, e.left], size: [win.width, tall], clip: null }
}

/**
 * The iframe lifted over the window for the page's overlays, hit-testable only inside `clip` (none: everywhere).
 * `origin`: where `position: fixed` at 0, 0 put it in the window. Not the window's corner when an ancestor contains fixed
 * boxes (a container query's `container-type`, a transform: a chat result's card): pulled back by that much.
 */
export function liftedStyle(win: Size, parity: 0 | 1, clip: string, origin: { x: number; y: number } = { x: 0, y: 0 }): Record<string, string> {
  return {
    position: 'fixed',
    left: `${-origin.x || 0}px`,
    top: `${-origin.y || 0}px`,
    width: `${win.width}px`,
    height: `${win.height + parity}px`,
    zIndex: LIFTED_Z,
    clipPath: clip,
    transform: ''
  }
}

/**
 * The page box for a lifted frame: still on P (`place`, in the window), its parts outside what Renshi shows of P
 * (`visible`: a scroller hid them) clipped away.
 */
export function liftedGeometry(place: Rect, visible: Rect, win: Size, parity: 0 | 1, tall: boolean): FrameGeometry {
  const e = edgesOf(place, win)
  const clip: [number, number, number, number] = [
    Math.max(0, visible.y - place.y),
    Math.max(0, place.x + place.width - visible.x - visible.width),
    Math.max(0, place.y + place.height - visible.y - visible.height),
    Math.max(0, visible.x - place.x)
  ]
  return {
    page: [e.top, e.right, tall ? null : e.bottom + parity, e.left],
    size: [win.width, win.height + parity],
    clip: clip.some((n) => n > 0.5) ? clip : null
  }
}

/** A page shown at a width of its own is at least this tall (as a window is), or as tall as its place. */
const SIZED_MIN_HEIGHT = 1000

/**
 * check_app's picture at `width`: the page box that wide at the frame's left, shrunk to fit a narrower place. The frame
 * stays at least as wide as the window, as a pane's is, so a media query (`lg:`) answers as it will for the user. Never
 * lifted: the page's overlays stay inside it.
 */
export function sizedFrame(place: Rect, win: Size, width: number, parity: 0 | 1): { style: Record<string, string>; geometry: FrameGeometry } {
  const scale = Math.min(1, place.width / width)
  const frame = Math.max(win.width, width)
  const height = Math.round(Math.min(place.height / scale, Math.max(place.height, SIZED_MIN_HEIGHT))) - parity
  return {
    style: {
      position: 'absolute',
      left: '0px',
      top: '0px',
      width: `${frame}px`,
      height: `${height}px`,
      zIndex: '',
      clipPath: '',
      transformOrigin: '0 0',
      transform: scale < 1 ? `scale(${scale})` : ''
    },
    geometry: { page: [0, frame - width, 0, 0], size: [frame, height], clip: null }
  }
}

/** The part of `rect` inside every one of `clips` (an empty rectangle when they don't meet). */
export function intersect(rect: Rect, clips: Rect[]): Rect {
  let { x, y } = rect
  let right = rect.x + rect.width
  let bottom = rect.y + rect.height
  for (const c of clips) {
    x = Math.max(x, c.x)
    y = Math.max(y, c.y)
    right = Math.min(right, c.x + c.width)
    bottom = Math.min(bottom, c.y + c.height)
  }
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) }
}

/**
 * A `clip-path` keeping only these rectangles (nonzero: overlapping ones add up), each grown by `pad`; nothing at all
 * when there are none.
 */
export function clipPath(rects: Rect[], pad = 0): string {
  const shown = rects.filter((r) => r.width > 0 && r.height > 0)
  if (!shown.length) return 'inset(50%)'
  const path = shown
    .map((r) => {
      const x = Math.floor(r.x - pad)
      const y = Math.floor(r.y - pad)
      const w = Math.ceil(r.width + 2 * pad)
      const h = Math.ceil(r.height + 2 * pad)
      return `M${x} ${y}h${w}v${h}h${-w}Z`
    })
    .join('')
  return `path('${path}')`
}

/** Whether the viewport has the size a geometry was made for (a pixel either way: zoom rounds). */
export const fits = (geometry: FrameGeometry, viewport: Size) =>
  Math.abs(viewport.width - geometry.size[0]) <= 1 && Math.abs(viewport.height - geometry.size[1]) <= 1

/** The page box's CSS (its insets, its clip) for a geometry. */
export function pageBoxStyle(geometry: FrameGeometry): Record<string, string> {
  const [top, right, bottom, left] = geometry.page
  const clip = geometry.clip
  return {
    '--renshi-page-top': `${top}px`,
    '--renshi-page-right': `${right}px`,
    '--renshi-page-bottom': bottom === null ? 'auto' : `${bottom}px`,
    '--renshi-page-left': `${left}px`,
    '--renshi-page-clip': clip ? `inset(${clip[0]}px ${clip[1]}px ${clip[2]}px ${clip[3]}px)` : 'none'
  }
}

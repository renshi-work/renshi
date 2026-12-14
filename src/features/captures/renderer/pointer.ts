import type { RecordingPointer } from '../shared'

/** The classic arrow, its tip at (0, 0), in units of its height (19). */
const ARROW: [number, number][] = [
  [0, 0],
  [0, 16],
  [4, 12.4],
  [6.8, 18.6],
  [9.4, 17.4],
  [6.7, 11.4],
  [11.6, 11.4]
]
const ARROW_HEIGHT = 19
/** The white outline's width, in the same units. */
const OUTLINE = 1.6

/** Where a page picture of `image`'s size sits on a `canvas`-sized frame: scaled to fit and centred (letterboxed). */
export function fitImage(canvas: { width: number; height: number }, image: { width: number; height: number }) {
  const scale = Math.min(canvas.width / image.width, canvas.height / image.height)
  const width = image.width * scale
  const height = image.height * scale
  return { x: (canvas.width - width) / 2, y: (canvas.height - height) / 2, width, height }
}

/** The pointer's tip and height in canvas pixels, on the page picture placed at `page`; null when it is off the page. */
export function pointerOnCanvas(at: RecordingPointer, page: { x: number; y: number; width: number; height: number }) {
  if (!at) return null
  return { x: page.x + at.x * page.width, y: page.y + at.y * page.height, height: at.size * page.height }
}

type ArrowContext = Pick<
  CanvasRenderingContext2D,
  'save' | 'restore' | 'translate' | 'scale' | 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'stroke'
> & {
  fillStyle: CanvasRenderingContext2D['fillStyle']
  strokeStyle: CanvasRenderingContext2D['strokeStyle']
  lineWidth: number
  lineJoin: CanvasLineJoin
}

/** Draws the arrow (black, white outline) with its tip at `tip`, `tip.height` pixels tall. */
export function drawPointer(ctx: ArrowContext, tip: { x: number; y: number; height: number }) {
  if (!(tip.height > 0)) return
  ctx.save()
  ctx.translate(tip.x, tip.y)
  const unit = tip.height / ARROW_HEIGHT
  ctx.scale(unit, unit)
  ctx.beginPath()
  ARROW.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  // The outline is stroked twice as wide and the fill covers its inner half.
  ctx.lineJoin = 'round'
  ctx.lineWidth = OUTLINE * 2
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.fillStyle = 'black'
  ctx.fill()
  ctx.restore()
}

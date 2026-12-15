import type { MarkColor, ScreenshotMark } from '../shared'

/** A rectangle in pixels of the picture being marked up. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Point {
  x: number
  y: number
}

export type MarkTool = 'select' | 'box' | 'arrow' | 'number' | 'text' | 'highlight' | 'blur'
export type RectMark = Extract<ScreenshotMark, { kind: 'box' | 'highlight' | 'blur' }>
export type ArrowMark = Extract<ScreenshotMark, { kind: 'arrow' }>
export type TextMark = Extract<ScreenshotMark, { kind: 'text' }>

export const MARK_COLORS: MarkColor[] = ['red', 'yellow', 'blue', 'green']
export const COLOR_LABELS: Record<MarkColor, string> = { red: 'Red', yellow: 'Yellow', blue: 'Blue', green: 'Green' }
/** Tailwind classes setting `currentColor` to a mark colour (tokens in @renshi/design theme.css). */
export const COLOR_CLASS: Record<MarkColor, string> = {
  red: 'text-mark-red',
  yellow: 'text-mark-yellow',
  blue: 'text-mark-blue',
  green: 'text-mark-green'
}
export const SWATCH_CLASS: Record<MarkColor, string> = {
  red: 'bg-mark-red',
  yellow: 'bg-mark-yellow',
  blue: 'bg-mark-blue',
  green: 'bg-mark-green'
}

/**
 * Sizes in CSS pixels of the page, multiplied by the picture's `unit` (its pixels per CSS pixel), so a mark is as
 * thick on a retina picture as on any other and does not change with the window.
 */
export const MARK_STROKE = 3
export const MARK_RADIUS = 4
export const ARROW_HEAD = 16
export const PIN_RADIUS = 12
export const PIN_RING = 2
export const PIN_FONT = 13
export const TEXT_SIZE = 20
/** Line height, the first baseline below the top and the halo's width, as fractions of the font size. */
export const TEXT_LINE = 1.25
export const TEXT_BASELINE = 0.95
export const TEXT_HALO = 0.24
export const HIGHLIGHT_OPACITY = 0.45
export const BLUR_RADIUS = 10
/** A blur at least this fraction of its area's short side: text as tall as the area is no longer readable. */
export const BLUR_SHARE = 0.25
/** A drag shorter than this (screen pixels) is a click, not a selection or a mark. */
export const MIN_DRAG = 4
/** How far from a mark (screen pixels) a click still picks it. */
export const HIT_SLOP = 6

/** The rectangle two corners span. */
export function spanBox(x1: number, y1: number, x2: number, y2: number): Box {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
}

/** `box` kept inside a `width` × `height` picture, in whole pixels. */
export function clampBox(box: Box, width: number, height: number): Box {
  const x = Math.max(0, Math.min(Math.round(box.x), width))
  const y = Math.max(0, Math.min(Math.round(box.y), height))
  return { x, y, w: Math.max(0, Math.min(Math.round(box.x + box.w), width) - x), h: Math.max(0, Math.min(Math.round(box.y + box.h), height) - y) }
}

export const inside = (p: Point, b: Box, slop = 0) => p.x >= b.x - slop && p.x <= b.x + b.w + slop && p.y >= b.y - slop && p.y <= b.y + b.h + slop

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

/** `start` with the edges `handle` holds moved by (dx, dy). */
export function resized(start: Box, handle: Handle, dx: number, dy: number): Box {
  let x1 = start.x
  let y1 = start.y
  let x2 = start.x + start.w
  let y2 = start.y + start.h
  if (handle.includes('w')) x1 += dx
  if (handle.includes('e')) x2 += dx
  if (handle.includes('n')) y1 += dy
  if (handle.includes('s')) y2 += dy
  return spanBox(x1, y1, x2, y2)
}

/** Where a handle sits on a box's outline, as fractions of its width and height. */
export function handleAt(handle: Handle): [number, number] {
  return [handle.includes('w') ? 0 : handle.includes('e') ? 1 : 0.5, handle.includes('n') ? 0 : handle.includes('s') ? 1 : 0.5]
}

/** The three corners of an arrow's head at (x2, y2), and where its shaft stops. */
export function arrowGeometry(m: Pick<ArrowMark, 'x1' | 'y1' | 'x2' | 'y2'>, head: number) {
  const angle = Math.atan2(m.y2 - m.y1, m.x2 - m.x1)
  const length = Math.hypot(m.x2 - m.x1, m.y2 - m.y1)
  const size = Math.min(head, length * 0.6)
  const spread = Math.PI / 7
  const point = (a: number) => ({ x: m.x2 - size * Math.cos(a), y: m.y2 - size * Math.sin(a) })
  const base = { x: m.x2 - size * 0.8 * Math.cos(angle), y: m.y2 - size * 0.8 * Math.sin(angle) }
  return { tip: { x: m.x2, y: m.y2 }, left: point(angle - spread), right: point(angle + spread), base }
}

export const isRect = (m: ScreenshotMark): m is RectMark => m.kind === 'box' || m.kind === 'highlight' || m.kind === 'blur'

/** Each number mark's label: its rank among the numbers, so deleting one renumbers the rest. */
export function numberLabels(marks: ScreenshotMark[]): Map<string, number> {
  const labels = new Map<string, number>()
  for (const m of marks) if (m.kind === 'number') labels.set(m.id, labels.size + 1)
  return labels
}

export function textLines(text: string): string[] {
  return text.split('\n')
}

let measurer: CanvasRenderingContext2D | null = null

/** The font a text mark is drawn with, the same in the editor's SVG and on the canvas. */
export function markFont(size: number, family: string) {
  return `700 ${size}px ${family}`
}

/** The box a text mark covers. */
export function textBox(m: Pick<TextMark, 'x' | 'y' | 'text' | 'size'>, family: string): Box {
  measurer ??= document.createElement('canvas').getContext('2d')
  const lines = textLines(m.text)
  let width = 0
  if (measurer) {
    measurer.font = markFont(m.size, family)
    for (const line of lines) width = Math.max(width, measurer.measureText(line).width)
  } else width = Math.max(...lines.map((l) => l.length)) * m.size * 0.6
  return { x: m.x, y: m.y, w: width, h: lines.length * m.size * TEXT_LINE }
}

/** The box a mark covers, for picking and the selection outline. */
export function markBounds(m: ScreenshotMark, unit: number, family: string): Box {
  if (isRect(m)) return { x: m.x, y: m.y, w: m.w, h: m.h }
  if (m.kind === 'arrow') return spanBox(m.x1, m.y1, m.x2, m.y2)
  if (m.kind === 'number') {
    const r = (PIN_RADIUS + PIN_RING) * unit
    return { x: m.x - r, y: m.y - r, w: 2 * r, h: 2 * r }
  }
  return textBox(m, family)
}

function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** The topmost mark at `p`; `slop` is in picture pixels. An empty box is picked by its outline, the others anywhere on them. */
export function hitTest(marks: ScreenshotMark[], p: Point, unit: number, family: string, slop: number): ScreenshotMark | null {
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]
    if (m.kind === 'arrow') {
      if (distanceToSegment(p, { x: m.x1, y: m.y1 }, { x: m.x2, y: m.y2 }) <= slop + MARK_STROKE * unit) return m
    } else if (m.kind === 'box') {
      const edge = slop + MARK_STROKE * unit
      if (inside(p, m, edge) && !inside(p, { x: m.x + edge, y: m.y + edge, w: m.w - 2 * edge, h: m.h - 2 * edge })) return m
    } else if (inside(p, markBounds(m, unit, family), slop)) return m
  }
  return null
}

/** `m` moved by (dx, dy). */
export function movedMark(m: ScreenshotMark, dx: number, dy: number): ScreenshotMark {
  if (m.kind === 'arrow') return { ...m, x1: m.x1 + dx, y1: m.y1 + dy, x2: m.x2 + dx, y2: m.y2 + dy }
  return { ...m, x: m.x + dx, y: m.y + dy }
}

/** `m` carried to another picture of the same page: `to` maps a point, `k` scales lengths. */
export function mappedMark(m: ScreenshotMark, to: (p: Point) => Point, k: number): ScreenshotMark {
  if (m.kind === 'arrow') {
    const a = to({ x: m.x1, y: m.y1 })
    const b = to({ x: m.x2, y: m.y2 })
    return { ...m, x1: a.x, y1: a.y, x2: b.x, y2: b.y }
  }
  const p = to({ x: m.x, y: m.y })
  if (isRect(m)) return { ...m, ...p, w: m.w * k, h: m.h * k }
  if (m.kind === 'text') return { ...m, ...p, size: m.size * k }
  return { ...m, ...p }
}

/** The marks with what undo and redo go back to (newest last in `past`, next first in `future`). */
export interface MarkHistory {
  marks: ScreenshotMark[]
  past: ScreenshotMark[][]
  future: ScreenshotMark[][]
}

/** `commit` a change (the future goes), `undo`, `redo`, or `map` every state (the marks carried to another picture). */
export type MarkHistoryAction =
  | { type: 'commit'; marks: ScreenshotMark[] }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'map'; map: (marks: ScreenshotMark[]) => ScreenshotMark[] }

/** The editor's history after `action`; the same object when undo or redo has nothing to go to. */
export function markHistory(h: MarkHistory, action: MarkHistoryAction): MarkHistory {
  switch (action.type) {
    case 'commit':
      return { marks: action.marks, past: [...h.past, h.marks], future: [] }
    case 'undo':
      return h.past.length ? { marks: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.marks, ...h.future] } : h
    case 'redo':
      return h.future.length ? { marks: h.future[0], past: [...h.past, h.marks], future: h.future.slice(1) } : h
    case 'map':
      return { marks: action.map(h.marks), past: h.past.map(action.map), future: h.future.map(action.map) }
  }
}

/** A drag on the picture, in its pixels; `x0`/`y0` where the pointer went down. */
export type MarkDrag = { x0: number; y0: number; x: number; y: number } & (
  | { kind: 'area' }
  | { kind: 'area-resize'; handle: Handle; start: Box }
  | { kind: 'draw'; tool: 'box' | 'highlight' | 'blur' | 'arrow' }
  | { kind: 'move'; id: string }
  | { kind: 'resize'; id: string; handle: Handle }
  | { kind: 'end'; id: string; end: 1 | 2 }
)

/** The mark a `draw` drag is making (id `draft`), else null. */
export function drawnMark(drag: MarkDrag | null, color: MarkColor): RectMark | ArrowMark | null {
  if (drag?.kind !== 'draw') return null
  if (drag.tool === 'arrow') return { id: 'draft', kind: 'arrow', color, x1: drag.x0, y1: drag.y0, x2: drag.x, y2: drag.y }
  return { id: 'draft', kind: drag.tool, color, ...spanBox(drag.x0, drag.y0, drag.x, drag.y) }
}

/** The marks as the screen shows them with `drag` applied (null: none, or one that has not moved far enough yet). */
export function draftMarks(marks: ScreenshotMark[], drag: MarkDrag | null, color: MarkColor): ScreenshotMark[] {
  if (!drag) return marks
  const dx = drag.x - drag.x0
  const dy = drag.y - drag.y0
  switch (drag.kind) {
    case 'draw':
      return [...marks, drawnMark(drag, color)!]
    case 'move':
      return marks.map((m) => (m.id === drag.id ? movedMark(m, dx, dy) : m))
    case 'resize':
      return marks.map((m) => (m.id === drag.id && isRect(m) ? { ...m, ...resized(m, drag.handle, dx, dy) } : m))
    case 'end':
      return marks.map((m) =>
        m.id === drag.id && m.kind === 'arrow' ? (drag.end === 1 ? { ...m, x1: m.x1 + dx, y1: m.y1 + dy } : { ...m, x2: m.x2 + dx, y2: m.y2 + dy }) : m
      )
    default:
      return marks
  }
}

/** The area as the screen shows it with `drag` applied (as `draftMarks`), kept inside a `width` × `height` picture. */
export function draftArea(drag: MarkDrag | null, crop: Box | null, width: number, height: number): Box | null {
  if (drag?.kind === 'area') return clampBox(spanBox(drag.x0, drag.y0, drag.x, drag.y), width, height)
  if (drag?.kind === 'area-resize') return clampBox(resized(drag.start, drag.handle, drag.x - drag.x0, drag.y - drag.y0), width, height)
  return crop
}

export function newMarkId() {
  return crypto.randomUUID().slice(0, 8)
}

/** The colours the marks are drawn in, read from the tokens so the canvas matches the editor. */
function markPalette() {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    red: read('--mark-red', '#ef4444'),
    yellow: read('--mark-yellow', '#facc15'),
    blue: read('--mark-blue', '#3b82f6'),
    green: read('--mark-green', '#22c55e'),
    halo: read('--mark-halo', '#ffffff'),
    ink: read('--mark-ink', '#1f2328')
  }
}

/**
 * A blur mark's radius in picture pixels: `BLUR_RADIUS` CSS pixels, or more over a tall area (a quarter of its short
 * side), so large text under it cannot be read either. `ScreenshotMarkLayer` and `renderScreenshot` both use it.
 */
export function blurRadius(m: RectMark, unit: number): number {
  return Math.max(BLUR_RADIUS * unit, Math.min(m.w, m.h) * BLUR_SHARE)
}

/** A pin's label is dark on yellow, light on the others. */
export const pinLabelDark = (color: MarkColor) => color === 'yellow'

/**
 * Cuts `crop` out of `image` and draws the marks on it as the editor shows them (ScreenshotMarkLayer): blurs, then
 * highlights, then the rest in the order they were made. `unit` is the picture's pixels per CSS pixel.
 */
export async function renderScreenshot(image: HTMLImageElement, crop: Box, marks: ScreenshotMark[], unit: number, family: string): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(crop.w))
  canvas.height = Math.max(1, Math.round(crop.h))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The screenshot could not be drawn.')
  const palette = markPalette()
  ctx.translate(-crop.x, -crop.y)
  ctx.drawImage(image, 0, 0)

  for (const m of marks) {
    if (m.kind !== 'blur') continue
    ctx.save()
    ctx.beginPath()
    ctx.rect(m.x, m.y, m.w, m.h)
    ctx.clip()
    ctx.filter = `blur(${blurRadius(m, unit)}px)`
    ctx.drawImage(image, 0, 0)
    ctx.restore()
  }

  for (const m of marks) {
    if (m.kind !== 'highlight') continue
    ctx.save()
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = HIGHLIGHT_OPACITY
    ctx.fillStyle = palette[m.color]
    ctx.fillRect(m.x, m.y, m.w, m.h)
    ctx.restore()
  }

  const labels = numberLabels(marks)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const m of marks) {
    const color = palette[m.color]
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = MARK_STROKE * unit
    if (m.kind === 'box') {
      ctx.beginPath()
      ctx.roundRect(m.x, m.y, m.w, m.h, MARK_RADIUS * unit)
      ctx.stroke()
    } else if (m.kind === 'arrow') {
      const { tip, left, right, base } = arrowGeometry(m, ARROW_HEAD * unit)
      ctx.beginPath()
      ctx.moveTo(m.x1, m.y1)
      ctx.lineTo(base.x, base.y)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(tip.x, tip.y)
      ctx.lineTo(left.x, left.y)
      ctx.lineTo(right.x, right.y)
      ctx.closePath()
      ctx.fill()
    } else if (m.kind === 'number') {
      ctx.beginPath()
      ctx.arc(m.x, m.y, PIN_RADIUS * unit, 0, Math.PI * 2)
      ctx.lineWidth = PIN_RING * 2 * unit
      ctx.strokeStyle = palette.halo
      ctx.stroke()
      ctx.fill()
      ctx.fillStyle = pinLabelDark(m.color) ? palette.ink : palette.halo
      ctx.font = markFont(PIN_FONT * unit, family)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(labels.get(m.id) ?? ''), m.x, m.y + unit)
    } else if (m.kind === 'text') {
      ctx.font = markFont(m.size, family)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.lineWidth = m.size * TEXT_HALO
      ctx.strokeStyle = palette.halo
      textLines(m.text).forEach((line, i) => {
        const y = m.y + m.size * (TEXT_BASELINE + i * TEXT_LINE)
        ctx.strokeText(line, m.x, y)
        ctx.fillText(line, m.x, y)
      })
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The screenshot could not be saved.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** An image loaded and decoded, for its size and for drawing it on a canvas. */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The picture could not be loaded.'))
    img.src = src
  })
}

/** Any image file (PNG, JPEG, GIF, WebP…) as PNG bytes. */
export async function imageFileToPng(file: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The image could not be read.')
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The image could not be read.')
  return new Uint8Array(await blob.arrayBuffer())
}

import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import type {
  Annotation,
  CaptureBrowser,
  ElementRef,
  MarkColor,
  PageContext,
  Screenshot,
  ScreenshotEdit,
  ScreenshotMark,
  ScreenshotMarks,
  ScreenshotSave,
  ScreenshotScope,
  ScreenshotSource
} from '../shared'

/** What the browser captured when the user picked an element; `screenshot` is a JPEG. */
export interface PickResult {
  page: PageContext
  element: ElementRef
  screenshot: Buffer | null
}

/** A decoded PNG: its size, and a small JPEG of its top for chips. */
export interface PngPicture {
  width: number
  height: number
  /** A JPEG at most `width` wide (never wider than the picture) and `maxHeight` tall, cut from the top. */
  thumbnail(width: number, maxHeight: number): Buffer
}

/** Reads pictures (Electron's `nativeImage` in the app, a fake in the tests): null when the bytes are not one. */
export interface PngCodec {
  decode(png: Buffer): PngPicture | null
}

/** A new, empty folder for one capture: <session files folder>/<its kind's folder>/<time>-<id>. */
export type CaptureFolder = (id: string, createdAt: number) => string

export function writeAnnotation(folder: CaptureFolder, pick: PickResult, feedback: string): Annotation {
  const id = randomUUID()
  const createdAt = Date.now()
  const dir = folder(id, createdAt)
  const annotation: Annotation = { kind: 'annotation', id, dir, createdAt, feedback, page: pick.page, element: pick.element }
  if (pick.screenshot) {
    annotation.screenshot = 'screenshot.jpg'
    writeFileSync(join(dir, annotation.screenshot), pick.screenshot)
  }
  writeFileSync(join(dir, 'annotation.json'), JSON.stringify(annotation, null, 2))
  return annotation
}

/** Thumbnails are this wide, and at most this tall (a full page keeps its top). */
const THUMBNAIL_WIDTH = 320
const THUMBNAIL_MAX_HEIGHT = 400

/** Where a screenshot comes from: its page and browser, or a pasted image's name. */
export interface ScreenshotOrigin {
  page?: PageContext
  browser?: CaptureBrowser
  name?: string
  /** The source picture of the screenshot this one is a new version of, when the editor kept it. */
  sourceFrom?: string
}

/**
 * Keeps a screenshot the user finished: the PNG they cropped and marked up, the uncropped picture with the marks
 * (so the editor can reopen it), its page and a thumbnail.
 */
export function writeScreenshot(folder: CaptureFolder, images: PngCodec, origin: ScreenshotOrigin, shot: ScreenshotSave): Screenshot {
  const id = randomUUID()
  const createdAt = Date.now()
  const dir = folder(id, createdAt)
  const screenshot: Screenshot = {
    kind: 'screenshot',
    id,
    dir,
    createdAt,
    ...(origin.page && { page: origin.page }),
    ...(origin.browser && { browser: origin.browser }),
    ...(origin.name && { name: origin.name }),
    scope: shot.scope,
    rect: { x: 0, y: 0, width: 0, height: 0 },
    marks: { boxes: 0, arrows: 0, blurs: 0 },
    image: '',
    size: { width: 0, height: 0 }
  }
  try {
    return writeScreenshotFiles(images, screenshot, shot, origin.sourceFrom)
  } catch (err) {
    rmSync(dir, { recursive: true, force: true })
    throw err
  }
}

/** A screenshot reopened in the editor, saved over itself. Files get new names so nothing shows a cached old picture. */
export function rewriteScreenshot(images: PngCodec, screenshot: Screenshot, shot: ScreenshotSave): Screenshot {
  const previous = [screenshot.image, screenshot.thumbnail, screenshot.edit?.source].filter((f): f is string => !!f)
  const next = writeScreenshotFiles(images, { ...screenshot }, shot, screenshot.edit && join(screenshot.dir, screenshot.edit.source))
  const kept = new Set([next.image, next.thumbnail, next.edit?.source])
  for (const file of previous) if (!kept.has(file)) rmSync(join(screenshot.dir, file), { force: true })
  return next
}

function writeScreenshotFiles(images: PngCodec, screenshot: Screenshot, shot: ScreenshotSave, sourceFrom?: string): Screenshot {
  const { png, picture } = readPng(images, shot.png)
  const version = Date.now().toString(36)
  const { dir } = screenshot
  screenshot.scope = SCOPES.includes(shot.scope) ? shot.scope : 'area'
  screenshot.rect = roundRect(shot.rect)
  screenshot.size = { width: picture.width, height: picture.height }
  screenshot.image = `screenshot-${version}.png`
  writeFileSync(join(dir, screenshot.image), png)
  delete screenshot.thumbnail
  try {
    const thumbnail = `thumbnail-${version}.jpg`
    writeFileSync(join(dir, thumbnail), picture.thumbnail(THUMBNAIL_WIDTH, THUMBNAIL_MAX_HEIGHT))
    screenshot.thumbnail = thumbnail
  } catch {
    /* chips fall back to the icon */
  }
  const edit = shot.edit
  const marks = sanitizeMarks(edit?.marks)
  screenshot.marks = summarizeMarks(marks)
  let source: string | null = null
  if (edit?.source) {
    source = `source-${version}.png`
    writeFileSync(join(dir, source), readPng(images, edit.source).png)
  } else if (sourceFrom && existsSync(sourceFrom)) {
    if (sourceFrom.startsWith(dir + sep)) source = sourceFrom.slice(dir.length + 1)
    else {
      source = `source-${version}.png`
      copyFileSync(sourceFrom, join(dir, source))
    }
  }
  if (source && edit) {
    const cssPerPx = Number(edit.cssPerPx)
    screenshot.edit = {
      source,
      of: SOURCES.includes(edit.of) ? edit.of : 'view',
      crop: roundBox(edit.crop),
      marks,
      cssPerPx: Number.isFinite(cssPerPx) && cssPerPx > 0 ? cssPerPx : 1
    }
  } else delete screenshot.edit
  writeFileSync(join(dir, 'screenshot.json'), JSON.stringify(screenshot, null, 2))
  return screenshot
}

/** The PNG's bytes and picture; anything else (a JPEG included) is refused. */
function readPng(images: PngCodec, bytes: Uint8Array) {
  const png = Buffer.from(bytes)
  const picture = png.subarray(0, 4).toString('hex') === '89504e47' ? images.decode(png) : null
  if (!picture) throw new Error('That screenshot could not be read.')
  return { png, picture }
}

const SCOPES: ScreenshotScope[] = ['area', 'visible', 'full', 'image']
const SOURCES: ScreenshotSource[] = ['view', 'full', 'image']
const COLORS: MarkColor[] = ['red', 'yellow', 'blue', 'green']
const MAX_MARKS = 500
const MAX_PEN_POINTS = 2000

const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** A pen's points: pairs of finite numbers, rounded to a tenth of a pixel; null under two. */
function penPoints(input: unknown): [number, number][] | null {
  if (!Array.isArray(input)) return null
  const points: [number, number][] = []
  for (const p of input.slice(0, MAX_PEN_POINTS)) {
    if (Array.isArray(p) && finite(p[0]) && finite(p[1])) points.push([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])
  }
  return points.length >= 2 ? points : null
}

/** Marks as the renderer sent them, kept only when well formed. */
export function sanitizeMarks(input: unknown): ScreenshotMark[] {
  if (!Array.isArray(input)) return []
  const marks: ScreenshotMark[] = []
  for (const m of input.slice(0, MAX_MARKS)) {
    if (!m || typeof m !== 'object') continue
    const id = typeof m.id === 'string' && m.id ? m.id.slice(0, 64) : randomUUID()
    const color: MarkColor = COLORS.includes(m.color) ? m.color : 'red'
    if (m.kind === 'box' || m.kind === 'highlight' || m.kind === 'blur') {
      marks.push({ id, kind: m.kind, color, x: num(m.x), y: num(m.y), w: Math.abs(num(m.w)), h: Math.abs(num(m.h)) })
    } else if (m.kind === 'arrow') {
      marks.push({ id, kind: 'arrow', color, x1: num(m.x1), y1: num(m.y1), x2: num(m.x2), y2: num(m.y2) })
    } else if (m.kind === 'number') {
      marks.push({ id, kind: 'number', color, x: num(m.x), y: num(m.y) })
    } else if (m.kind === 'text' && typeof m.text === 'string' && m.text.trim()) {
      marks.push({ id, kind: 'text', color, x: num(m.x), y: num(m.y), text: m.text.slice(0, 2000), size: Math.max(1, num(m.size)) })
    } else if (m.kind === 'pen') {
      const points = penPoints(m.points)
      if (points) marks.push({ id, kind: 'pen', color, points })
    }
  }
  return marks
}

/** How many marks of each kind, and the texts: what the agent is told about them. */
export function summarizeMarks(marks: ScreenshotMark[]): ScreenshotMarks {
  const count = (kind: ScreenshotMark['kind']) => marks.filter((m) => m.kind === kind).length
  return {
    boxes: count('box'),
    arrows: count('arrow'),
    blurs: count('blur'),
    numbers: count('number'),
    highlights: count('highlight'),
    pens: count('pen'),
    texts: marks.flatMap((m) => (m.kind === 'text' ? [m.text.trim()] : []))
  }
}

const roundRect = (r: ScreenshotSave['rect']) => ({
  x: Math.round(Number(r?.x) || 0),
  y: Math.round(Number(r?.y) || 0),
  width: Math.round(Number(r?.width) || 0),
  height: Math.round(Number(r?.height) || 0)
})
const roundBox = (b: ScreenshotEdit['crop'] | undefined) => ({
  x: Math.round(num(b?.x)),
  y: Math.round(num(b?.y)),
  w: Math.round(Math.abs(num(b?.w))),
  h: Math.round(Math.abs(num(b?.h)))
})

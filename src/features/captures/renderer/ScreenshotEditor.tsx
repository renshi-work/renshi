import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  EyeOffIcon,
  HighlighterIcon,
  MousePointer2Icon,
  PenLineIcon,
  Redo2Icon,
  SquareIcon,
  TypeIcon,
  Undo2Icon
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { FullPageCapture, MarkColor, ScreenshotMark, ScreenshotSave, ScreenshotScope, ScreenshotSource } from '../shared'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { Spinner } from '@renshi/design/components/spinner'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { AddToChatButton } from '@/chat/AddToChatButton'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ToolbarButton } from '@/components/ToolbarButton'
import { useElementWidth } from '@/hooks/use-element-width'
import { dataUrlBytes } from '@/lib/artifacts'
import { chatTargetKey, chatsFull, useChatTargets } from '@/chat/chat-targets'
import { errorMessage } from '@/lib/errors'
import {
  arrowGeometry,
  clampBox,
  COLOR_CLASS,
  COLOR_LABELS,
  draftArea,
  draftMarks,
  draggedTo,
  dragMoved,
  drawnMark,
  HANDLES,
  handleAt,
  hitTest,
  HIT_SLOP,
  isResizable,
  loadImage,
  mappedMark,
  MARK_COLORS,
  markBounds,
  markHistory,
  MIN_DRAG,
  newMarkId,
  PEN_TOLERANCE,
  renderScreenshot,
  simplifyPoints,
  SWATCH_CLASS,
  TEXT_LINE,
  TEXT_SIZE,
  toolbarFolds,
  escapeAction,
  type Box,
  type Handle,
  type MarkDrag,
  type MarkHistory,
  type MarkTool,
  type Point,
  type TextMark
} from './screenshot'
import { ScreenshotMarkLayer } from './ScreenshotMarkLayer'
import { ScreenshotMinimap } from './ScreenshotMinimap'
import { ariaShortcut, shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { systemClient } from '@/lib/clients'


/** What the editor opens on. */
export interface ScreenshotStart {
  of: ScreenshotSource
  /** PNG data URL. */
  image: string
  /** The CSS width the picture shows (the view's), giving its CSS pixels per pixel; or that ratio itself. */
  cssWidth?: number
  cssPerPx?: number
  /** Where the view was scrolled to (CSS pixels): places its marks on the whole page and back. */
  scroll?: Point
  /** An area of the picture, in its pixels. */
  crop?: Box | null
  marks?: ScreenshotMark[]
}

interface Picture {
  of: ScreenshotSource
  image: string
  width: number
  height: number
  cssPerPx: number
}

/** What pressing one of the little squares on the area or a mark starts. */
type HandleStart = { kind: 'area-resize'; handle: Handle; start: Box } | { kind: 'resize'; id: string; handle: Handle } | { kind: 'end'; id: string; end: 1 | 2 }

const TOOLS: Array<{ tool: MarkTool; label: string; key: string; icon: LucideIcon | null }> = [
  { tool: 'select', label: 'Select', key: 'v', icon: MousePointer2Icon },
  { tool: 'box', label: 'Box', key: 'b', icon: SquareIcon },
  { tool: 'arrow', label: 'Arrow', key: 'a', icon: ArrowUpRightIcon },
  { tool: 'pen', label: 'Pen', key: 'p', icon: PenLineIcon },
  { tool: 'number', label: 'Number', key: 'n', icon: null },
  { tool: 'text', label: 'Text', key: 't', icon: TypeIcon },
  { tool: 'highlight', label: 'Highlight', key: 'h', icon: HighlighterIcon },
  { tool: 'blur', label: 'Blur', key: 'k', icon: EyeOffIcon }
]
const TOOL_KEYS = Object.fromEntries(TOOLS.map((t) => [t.key, t.tool])) as Record<string, MarkTool>

const WHOLE_LABELS: Record<ScreenshotSource, string> = { view: 'Visible', full: 'Full page', image: 'Whole image' }

const HANDLE_CURSOR: Record<Handle, string> = {
  n: 'cursor-ns-resize',
  s: 'cursor-ns-resize',
  e: 'cursor-ew-resize',
  w: 'cursor-ew-resize',
  ne: 'cursor-nesw-resize',
  sw: 'cursor-nesw-resize',
  nw: 'cursor-nwse-resize',
  se: 'cursor-nwse-resize'
}
const TOOL_CURSOR: Record<MarkTool, string> = {
  select: 'cursor-default',
  text: 'cursor-text',
  box: 'cursor-crosshair',
  arrow: 'cursor-crosshair',
  pen: 'cursor-crosshair',
  number: 'cursor-crosshair',
  highlight: 'cursor-crosshair',
  blur: 'cursor-crosshair'
}

/** Space around a pasted image or a whole page (screen pixels); the view fills its place, as the page did. */
const PICTURE_PADDING = 16
/** A pasted image is drawn on as if it were this many CSS pixels wide (marks keep a readable size on large ones). */
const IMAGE_CSS_WIDTH = 1440

function useBoxSize(ref: RefObject<HTMLElement | null>, key: unknown) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, key])
  return size
}

/** The picture's pixels per CSS pixel: marks are sized in CSS pixels of the page. */
function pictureUnit(p: Picture) {
  return p.of === 'image' ? Math.max(1, p.width / IMAGE_CSS_WIDTH) : 1 / p.cssPerPx
}

/**
 * The screenshot editor: a bar in place of the browser's toolbar (what it shows: an area, everything visible, the
 * whole page; the tools; colours; undo/redo; Copy, Cancel, save) over the picture. Marks are kept in pixels of the
 * picture they are drawn on, so the window's size changes nothing, and stay editable once saved (`ScreenshotSave.edit`).
 * The browser opens it on the frozen view (`loadFullPage` fetches the whole page); Captures reopens a saved one.
 */
export function ScreenshotEditor({
  start,
  loadFullPage,
  keepsSource = false,
  saveLabel = 'Save',
  chooseChat = false,
  driver,
  notice,
  className,
  onSave,
  onCancel,
  onError
}: {
  start: ScreenshotStart
  loadFullPage?: () => Promise<FullPageCapture>
  /** The picture is already stored with the screenshot being edited: it is not sent again. */
  keepsSource?: boolean
  /** The save button without `chooseChat`. */
  saveLabel?: string
  /** The save button picks the chat (`AddToChatButton`): from the browser, not when editing a saved one. */
  chooseChat?: boolean
  /** Named in the chat menu: the chat whose agent drives the browser. */
  driver?: ChatId
  /** Shown under the bar (an error). */
  notice?: ReactNode
  className?: string
  /** `target` with `chooseChat`: nothing for the chat on screen, the chat picked, or null for a new chat. */
  onSave: (shot: ScreenshotSave, target?: ChatId | null) => Promise<void>
  onCancel: () => void
  onError: (error: string) => void
}) {
  const targets = useChatTargets()
  const choice = chooseChat && !!targets
  const [menuOpen, setMenuOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const images = useRef(new Map<ScreenshotSource, HTMLImageElement>())
  // A text field closing twice (blur after Esc, ⌘↵) must keep its text once.
  const finished = useRef<string | null>(null)

  const [pictures, setPictures] = useState<Partial<Record<ScreenshotSource, Picture>>>({})
  const [current, setCurrent] = useState<ScreenshotSource>(start.of)
  const [cropMode, setCropMode] = useState(!!start.crop)
  const [crop, setCrop] = useState<Box | null>(start.crop ?? null)
  const [history, setHistory] = useState<MarkHistory>({ marks: start.marks ?? [], past: [], future: [] })
  const [tool, setTool] = useState<MarkTool>('pen')
  const [color, setColor] = useState<MarkColor>('red')
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<MarkDrag | null>(null)
  const [editing, setEditing] = useState<{ mark: TextMark; isNew: boolean; original: string } | null>(null)
  const [loadingFull, setLoadingFull] = useState(false)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [family] = useState(() => getComputedStyle(document.body).fontFamily || 'sans-serif')

  const width = useElementWidth(root)
  const folds = toolbarFolds(width)
  const compact = folds.colours
  const pic = pictures[current]
  const full = current === 'full'
  const area = useBoxSize(full ? scroller : body, current)
  const marks = history.marks
  const unit = pic ? pictureUnit(pic) : 1

  useEffect(() => root.current?.focus(), [])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  useEffect(() => {
    let cancelled = false
    loadImage(start.image).then(
      (img) => {
        if (cancelled) return
        images.current.set(start.of, img)
        const cssPerPx = start.cssPerPx ?? (start.cssWidth ? start.cssWidth / img.naturalWidth : 1)
        setPictures({ [start.of]: { of: start.of, image: start.image, width: img.naturalWidth, height: img.naturalHeight, cssPerPx } })
      },
      (err) => onError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
    // The editor is keyed by what it opens on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Screen pixels per picture pixel: the picture fits its place, never larger than the page showed it.
  const pad = current === 'view' ? 0 : PICTURE_PADDING
  const ratio = pic
    ? Math.max(
        0.01,
        full
          ? Math.min((area.width - 2 * pad) / pic.width, pic.cssPerPx)
          : Math.min((area.width - 2 * pad) / pic.width, (area.height - 2 * pad) / pic.height, pic.of === 'image' ? 1 / unit : pic.cssPerPx)
      )
    : 1
  const stageSize = pic ? { width: pic.width * ratio, height: pic.height * ratio } : { width: 0, height: 0 }
  const slop = HIT_SLOP / ratio

  const whole: Box | null = pic ? { x: 0, y: 0, w: pic.width, h: pic.height } : null
  const kept = cropMode ? crop : whole
  const scope: ScreenshotScope = cropMode ? 'area' : current === 'view' ? 'visible' : current === 'full' ? 'full' : 'image'
  const wholes: ScreenshotSource[] = start.of === 'view' && loadFullPage ? ['view', 'full'] : [start.of]

  // ---- history ---------------------------------------------------------------

  const commit = (next: ScreenshotMark[]) => setHistory((h) => markHistory(h, { type: 'commit', marks: next }))
  const undo = () => {
    if (!history.past.length) return
    setSelected(null)
    setHistory((h) => markHistory(h, { type: 'undo' }))
  }
  const redo = () => {
    if (!history.future.length) return
    setSelected(null)
    setHistory((h) => markHistory(h, { type: 'redo' }))
  }

  // ---- what the picture shows ------------------------------------------------

  /** Carries the marks (and their history) to the other picture of the same page. */
  const switchTo = (to: Picture) => {
    const from = pictures[current]
    if (!from || from.of === to.of) return
    const offset = start.scroll ?? { x: 0, y: 0 }
    const sign = from.of === 'view' ? 1 : -1
    const map = (p: Point) => ({ x: (p.x * from.cssPerPx + sign * offset.x) / to.cssPerPx, y: (p.y * from.cssPerPx + sign * offset.y) / to.cssPerPx })
    const k = from.cssPerPx / to.cssPerPx
    const all = (ms: ScreenshotMark[]) => ms.map((m) => mappedMark(m, map, k))
    setHistory((h) => markHistory(h, { type: 'map', map: all }))
    setCurrent(to.of)
    setCrop(null)
    setSelected(null)
  }
  const changeScope = async (value: string) => {
    if (!value || saving) return
    onError('')
    if (value === 'area') {
      setCropMode(true)
      return
    }
    const of = value as ScreenshotSource
    setCropMode(false)
    if (of === current) return
    const known = pictures[of]
    if (known) return switchTo(known)
    if (of !== 'full' || !loadFullPage) return
    setLoadingFull(true)
    try {
      const capture = await loadFullPage()
      const img = await loadImage(capture.image)
      images.current.set('full', img)
      const picture: Picture = { of: 'full', image: capture.image, width: img.naturalWidth, height: img.naturalHeight, cssPerPx: capture.width / img.naturalWidth }
      setPictures((p) => ({ ...p, full: picture }))
      switchTo(picture)
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setLoadingFull(false)
      root.current?.focus()
    }
  }

  // ---- pointer ---------------------------------------------------------------

  const toPicture = (e: { clientX: number; clientY: number }): Point => {
    const r = stageRef.current!.getBoundingClientRect()
    const w = pic?.width ?? 1
    const h = pic?.height ?? 1
    return {
      x: Math.max(0, Math.min(((e.clientX - r.left) * w) / r.width, w)),
      y: Math.max(0, Math.min(((e.clientY - r.top) * h) / r.height, h))
    }
  }
  const moved = (d: MarkDrag) => dragMoved(d, MIN_DRAG / ratio)
  const clamp = (b: Box) => clampBox(b, pic?.width ?? 0, pic?.height ?? 0)

  // The marks and the area as the screen shows them, with the drag under way applied once it moved far enough.
  const live = drag && moved(drag) ? drag : null
  const draft = drawnMark(live, color)
  const shown = draftMarks(marks, live, color)
  const cropShown = draftArea(live, crop, pic?.width ?? 0, pic?.height ?? 0)

  const startEditing = (mark: TextMark, isNew: boolean) => {
    finished.current = null
    setSelected(null)
    setEditing({ mark, isNew, original: mark.text })
  }
  /** Ends typing in a text mark; returns the marks with it, so a save right after has it. */
  const finishEditing = (): ScreenshotMark[] => {
    if (!editing || finished.current === editing.mark.id) return marks
    finished.current = editing.mark.id
    setEditing(null)
    const text = editing.mark.text.replace(/\s+$/, '')
    let next = marks
    if (!text.trim()) {
      if (!editing.isNew) next = marks.filter((m) => m.id !== editing.mark.id)
    } else if (editing.isNew) next = [...marks, { ...editing.mark, text }]
    else if (text !== editing.original) next = marks.map((m) => (m.id === editing.mark.id ? { ...editing.mark, text } : m))
    if (next !== marks) commit(next)
    return next
  }

  const pointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !pic || saving) return
    if (editing) {
      finishEditing()
      return
    }
    const p = toPicture(e)
    const at = { x0: p.x, y0: p.y, x: p.x, y: p.y }
    const capture = () => e.currentTarget.setPointerCapture(e.pointerId)
    // In Area, a drag outside the area (or before there is one) picks a new one.
    if (cropMode && (!crop || p.x < crop.x || p.y < crop.y || p.x > crop.x + crop.w || p.y > crop.y + crop.h)) {
      capture()
      setSelected(null)
      setDrag({ kind: 'area', ...at })
      return
    }
    if (tool === 'select') {
      const hit = hitTest(marks, p, unit, family, slop)
      setSelected(hit?.id ?? null)
      if (hit) {
        if (hit.kind !== 'blur') setColor(hit.color)
        capture()
        setDrag({ kind: 'move', id: hit.id, ...at })
      }
    } else if (tool === 'number') {
      commit([...marks, { id: newMarkId(), kind: 'number', color, x: p.x, y: p.y }])
    } else if (tool === 'text') {
      const hit = hitTest(marks, p, unit, family, slop)
      if (hit?.kind === 'text') startEditing(hit, false)
      else {
        const size = TEXT_SIZE * unit
        startEditing({ id: newMarkId(), kind: 'text', color, x: p.x, y: Math.max(0, p.y - (size * TEXT_LINE) / 2), text: '', size }, true)
      }
    } else if (tool === 'pen') {
      capture()
      setDrag({ kind: 'pen', points: [[p.x, p.y]], ...at })
    } else {
      capture()
      setDrag({ kind: 'draw', tool, ...at })
    }
  }
  const pointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    // A drawing takes every position the pointer went through since the last frame, not only the last one.
    const events = drag.kind === 'pen' ? (e.nativeEvent.getCoalescedEvents?.() ?? []) : []
    let next = drag
    for (const ev of events.length ? events : [e]) {
      const p = toPicture(ev)
      next = draggedTo(next, p.x, p.y)
    }
    setDrag(next)
  }
  const pointerUp = () => {
    if (!drag) return
    setDrag(null)
    if (drag.kind === 'area' || drag.kind === 'area-resize') {
      // A click without a drag keeps the area there was.
      if (moved(drag) && cropShown && cropShown.w * ratio >= MIN_DRAG && cropShown.h * ratio >= MIN_DRAG) setCrop(cropShown)
      return
    }
    if (!moved(drag)) return
    if (drag.kind === 'pen' && draft?.kind === 'pen') {
      commit([...marks, { ...draft, id: newMarkId(), points: simplifyPoints(draft.points, PEN_TOLERANCE * unit) }])
    } else if (drag.kind === 'draw' && draft && draft.kind !== 'pen') {
      const big = draft.kind === 'arrow' ? true : draft.w * ratio >= MIN_DRAG && draft.h * ratio >= MIN_DRAG
      if (big) commit([...marks, { ...draft, id: newMarkId() }])
    } else commit(shown)
  }
  const handleDown = (e: PointerEvent<HTMLDivElement>, start: HandleStart) => {
    if (e.button !== 0 || saving) return
    e.stopPropagation()
    stageRef.current?.setPointerCapture(e.pointerId)
    const p = toPicture(e)
    setDrag({ ...start, x0: p.x, y0: p.y, x: p.x, y: p.y })
  }
  const doubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (tool !== 'select' || !pic) return
    const hit = hitTest(marks, toPicture(e), unit, family, slop)
    if (hit?.kind === 'text') startEditing(hit, false)
  }

  // ---- colours, tools --------------------------------------------------------

  const pickColor = (c: MarkColor) => {
    setColor(c)
    const mark = selected && marks.find((m) => m.id === selected)
    if (mark && mark.color !== c && mark.kind !== 'blur') commit(marks.map((m) => (m.id === selected ? { ...m, color: c } : m)))
    root.current?.focus()
  }
  const pickTool = (t: MarkTool) => {
    finishEditing()
    setTool(t)
    if (t !== 'select') setSelected(null)
  }
  const deleteSelected = () => {
    if (!selected) return
    commit(marks.filter((m) => m.id !== selected))
    setSelected(null)
  }

  // ---- save, copy ------------------------------------------------------------

  const result = async (ms: ScreenshotMark[]): Promise<ScreenshotSave> => {
    const img = images.current.get(current)
    if (!pic || !img || !kept) throw new Error('Drag the area to keep first.')
    const box = clamp(kept)
    if (!box.w || !box.h) throw new Error('Drag the area to keep first.')
    const png = await renderScreenshot(img, box, ms, unit, family)
    const css = pic.cssPerPx
    return {
      png,
      scope,
      rect: { x: box.x * css, y: box.y * css, width: box.w * css, height: box.h * css },
      edit: { source: keepsSource ? null : dataUrlBytes(pic.image), of: current, crop: box, marks: ms, cssPerPx: css }
    }
  }
  const save = async (ms = marks, target?: ChatId | null) => {
    if (saving || !kept) return
    setSaving(true)
    onError('')
    try {
      await onSave(await result(ms), target)
    } catch (err) {
      onError(errorMessage(err))
      setSaving(false)
    }
  }
  const copy = async () => {
    onError('')
    try {
      await systemClient.copyImage((await result(finishEditing())).png)
      setCopied(true)
    } catch (err) {
      onError(errorMessage(err))
    }
  }

  const keyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLTextAreaElement || e.nativeEvent.isComposing) return
    // Keys in a menu or popover of the toolbar (portalled out of the editor) are theirs.
    if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (e.key === 'Escape') {
      // A tooltip, menu or popover closing on it took it first (`defaultPrevented`): one Escape closes only that.
      const action = escapeAction({ taken: e.defaultPrevented, dragging: !!drag, selected: !!selected })
      e.preventDefault()
      if (action === 'drop-drag') setDrag(null)
      else if (action === 'deselect') setSelected(null)
      else if (action === 'close') onCancel()
    } else if (mod && e.key === 'Enter') {
      e.preventDefault()
      const key = chatTargetKey(e)
      if (key === 'default' || !choice) void save()
      else if (key === 'menu') setMenuOpen(!!kept)
      else if (targets && !chatsFull(targets)) void save(marks, null)
    } else if (mod && key === 'z') {
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    } else if (mod && key === 'y') {
      e.preventDefault()
      redo()
    } else if (mod && key === 'c' && !getSelection()?.toString()) {
      e.preventDefault()
      void copy()
    } else if (!mod && !e.altKey && (e.key === 'Backspace' || e.key === 'Delete') && selected) {
      e.preventDefault()
      deleteSelected()
    } else if (!mod && !e.altKey && !(e.target instanceof HTMLInputElement) && TOOL_KEYS[key]) {
      e.preventDefault()
      pickTool(TOOL_KEYS[key])
    }
  }

  // ---- drawing ---------------------------------------------------------------

  const pctX = (x: number) => (pic ? `${(x / pic.width) * 100}%` : undefined)
  const pctY = (y: number) => (pic ? `${(y / pic.height) * 100}%` : undefined)
  const selectedMark = tool === 'select' && !editing ? shown.find((m) => m.id === selected) : undefined
  const dragging = !!drag && moved(drag)
  const showCropHandles = cropMode && !!crop && !(drag?.kind === 'area' || drag?.kind === 'area-resize') && !saving
  const showSize = (drag?.kind === 'area' || drag?.kind === 'area-resize') && cropShown && pic

  const handle = (key: string, at: Point, start: HandleStart, cursor: string) => (
    <div
      key={key}
      aria-hidden="true"
      onPointerDown={(e) => handleDown(e, start)}
      className={cn('absolute z-20 size-2.5 -translate-1/2 rounded-xs border border-background bg-primary', cursor)}
      style={{ left: pctX(at.x), top: pctY(at.y) }}
    />
  )

  const picture = pic && (
    <>
      <ScreenshotMarkLayer
        image={pic.image}
        width={pic.width}
        height={pic.height}
        marks={shown}
        unit={unit}
        hidden={editing?.mark.id}
        className="pointer-events-none absolute inset-0 size-full"
      >
        {cropMode && (
          <path
            className="fill-scrim"
            fillRule="evenodd"
            d={`M0 0H${pic.width}V${pic.height}H0Z${cropShown ? `M${cropShown.x} ${cropShown.y}h${cropShown.w}v${cropShown.h}h${-cropShown.w}Z` : ''}`}
          />
        )}
        {cropMode && cropShown && (
          <rect
            x={cropShown.x}
            y={cropShown.y}
            width={cropShown.w}
            height={cropShown.h}
            fill="none"
            className="stroke-primary"
            strokeWidth={1 / ratio}
            strokeDasharray={drag?.kind === 'area' ? `${4 / ratio} ${3 / ratio}` : undefined}
          />
        )}
        {selectedMark &&
          (() => {
            const b = markBounds(selectedMark, unit, family)
            const m = 3 / ratio
            return (
              <rect
                x={b.x - m}
                y={b.y - m}
                width={b.w + 2 * m}
                height={b.h + 2 * m}
                fill="none"
                className="stroke-primary"
                strokeWidth={1 / ratio}
                strokeDasharray={`${4 / ratio} ${3 / ratio}`}
              />
            )
          })()}
      </ScreenshotMarkLayer>
      {showCropHandles &&
        crop &&
        HANDLES.map((h) => {
          const [fx, fy] = handleAt(h)
          return handle(`crop-${h}`, { x: crop.x + crop.w * fx, y: crop.y + crop.h * fy }, { kind: 'area-resize', handle: h, start: crop }, HANDLE_CURSOR[h])
        })}
      {selectedMark &&
        !dragging &&
        isResizable(selectedMark) &&
        HANDLES.map((h) => {
          const [fx, fy] = handleAt(h)
          const b = markBounds(selectedMark, unit, family)
          return handle(`mark-${h}`, { x: b.x + b.w * fx, y: b.y + b.h * fy }, { kind: 'resize', id: selectedMark.id, handle: h }, HANDLE_CURSOR[h])
        })}
      {selectedMark &&
        !dragging &&
        selectedMark.kind === 'arrow' &&
        ([1, 2] as const).map((end) => {
          const m = selectedMark
          const at = end === 1 ? { x: m.x1, y: m.y1 } : arrowGeometry(m, 0).tip
          return handle(`end-${end}`, at, { kind: 'end', id: m.id, end }, 'cursor-move')
        })}
      {showSize && (
        <span
          className="pointer-events-none absolute z-20 mt-1.5 -translate-x-full rounded-sm bg-popover px-1.5 py-0.5 text-xs text-popover-foreground tabular-nums shadow-sm"
          style={{ left: pctX(cropShown.x + cropShown.w), top: pctY(cropShown.y + cropShown.h) }}
        >
          {Math.round(cropShown.w * pic.cssPerPx)} × {Math.round(cropShown.h * pic.cssPerPx)}
        </span>
      )}
      {editing && (
        <textarea
          // Typing starts where the user clicked.
          autoFocus
          aria-label="Text on the screenshot"
          value={editing.mark.text}
          spellCheck={false}
          rows={1}
          className={cn(
            'absolute z-20 field-sizing-content min-w-4 resize-none overflow-hidden rounded-xs bg-transparent p-0 font-sans font-bold whitespace-pre outline-1 outline-current outline-dashed',
            COLOR_CLASS[editing.mark.color]
          )}
          style={{ left: pctX(editing.mark.x), top: pctY(editing.mark.y), fontSize: editing.mark.size * ratio, lineHeight: TEXT_LINE }}
          onChange={(e) => setEditing({ ...editing, mark: { ...editing.mark, text: e.target.value } })}
          onBlur={() => finishEditing()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              root.current?.focus()
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              e.stopPropagation()
              void save(finishEditing())
            }
          }}
        />
      )}
    </>
  )

  const stageProps = {
    ref: stageRef,
    onPointerDown: pointerDown,
    onPointerMove: pointerMove,
    onPointerUp: pointerUp,
    onPointerCancel: () => setDrag(null),
    // The press that opens a text field must not move the focus to the editor behind it.
    onMouseDown: (e: MouseEvent) => {
      if (tool === 'text') e.preventDefault()
    },
    onDoubleClick: doubleClick
  }
  const cursor = cropMode && !crop ? 'cursor-crosshair' : TOOL_CURSOR[tool]
  const minimap = full && pic && stageSize.height > area.height * 1.25
  const scopeLabel = cropMode ? 'Area' : WHOLE_LABELS[current]
  const toolInfo = TOOLS.find((t) => t.tool === tool) ?? TOOLS[0]
  const toolIcon = (Icon: LucideIcon | null) =>
    Icon ? <Icon /> : <span className="flex size-4 items-center justify-center rounded-full border-2 border-current text-xs leading-none font-bold">1</span>
  const toolButtons = () =>
    TOOLS.map(({ tool: t, label, key, icon }) => (
      <ToolbarButton
        key={t}
        tooltip={label}
        shortcut={key}
        aria-label={label}
        aria-pressed={tool === t}
        variant={tool === t ? 'secondary' : 'ghost'}
        onClick={() => pickTool(t)}
      >
        {toolIcon(icon)}
      </ToolbarButton>
    ))
  const swatch = (c: MarkColor) => <span className={cn('size-3.5 rounded-full', SWATCH_CLASS[c])} />

  return (
    <div
      ref={root}
      tabIndex={-1}
      aria-label="Screenshot editor"
      className={cn('flex flex-col overflow-hidden bg-background outline-none', className)}
      onKeyDown={keyDown}
    >
      <div role="toolbar" aria-label="Screenshot" className="scrollbar-none flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b px-2">
        {folds.scope ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label={`What to keep: ${scopeLabel}`} className="shrink-0">
                {loadingFull && <Spinner />}
                {scopeLabel}
                <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup value={cropMode ? 'area' : current} onValueChange={(v) => void changeScope(v)}>
                <DropdownMenuRadioItem value="area">Area</DropdownMenuRadioItem>
                {wholes.map((of) => (
                  <DropdownMenuRadioItem key={of} value={of} disabled={of === 'full' && loadingFull}>
                    {WHOLE_LABELS[of]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="What to keep"
            value={cropMode ? 'area' : current}
            onValueChange={(v) => void changeScope(v)}
            className="shrink-0"
          >
            <ToggleGroupItem value="area">Area</ToggleGroupItem>
            {wholes.map((of) => (
              <ToggleGroupItem key={of} value={of} disabled={of === 'full' && loadingFull}>
                {of === 'full' && loadingFull && <Spinner />}
                {WHOLE_LABELS[of]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <Separator orientation="vertical" className="mx-1 h-4 self-center" />
        {folds.tools ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={`Tool: ${toolInfo.label}`} className="shrink-0">
                <span className="-mx-1 flex items-center gap-0.5">
                  {toolIcon(toolInfo.icon)}
                  <ChevronDownIcon />
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup value={tool} onValueChange={(t) => pickTool(t as MarkTool)}>
                {TOOLS.map(({ tool: t, label, key, icon }) => (
                  <DropdownMenuRadioItem key={t} value={t}>
                    {toolIcon(icon)}
                    {label}
                    <DropdownMenuShortcut>{shortcutLabel(key)}</DropdownMenuShortcut>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5">{toolButtons()}</div>
        )}
        <Separator orientation="vertical" className="mx-1 h-4 self-center" />
        {compact ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Colour: ${COLOR_LABELS[color]}`} className="shrink-0">
                {swatch(color)}
              </Button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="start" padding="sm" className="w-auto flex-row gap-0.5">
              {MARK_COLORS.map((c) => (
                <Button key={c} variant={color === c ? 'secondary' : 'ghost'} size="icon-sm" aria-label={COLOR_LABELS[c]} aria-pressed={color === c} onClick={() => pickColor(c)}>
                  {swatch(c)}
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Colour">
            {MARK_COLORS.map((c) => (
              <ToolbarButton
                key={c}
                tooltip={COLOR_LABELS[c]}
                aria-label={COLOR_LABELS[c]}
                aria-pressed={color === c}
                variant={color === c ? 'secondary' : 'ghost'}
                onClick={() => pickColor(c)}
              >
                {swatch(c)}
              </ToolbarButton>
            ))}
          </div>
        )}
        <Separator orientation="vertical" className="mx-1 h-4 self-center" />
        <div className="flex shrink-0 items-center gap-0.5">
          <ToolbarButton tooltip="Undo" shortcut="mod+z" aria-label="Undo" disabled={!history.past.length} onClick={undo}>
            <Undo2Icon />
          </ToolbarButton>
          <ToolbarButton tooltip="Redo" shortcut="mod+shift+z" aria-label="Redo" disabled={!history.future.length} onClick={redo}>
            <Redo2Icon />
          </ToolbarButton>
        </div>
        <span className="min-w-2 flex-1" />
        <div className="flex shrink-0 items-center gap-1">
          <ToolbarButton
            tooltip={copied ? 'Copied' : 'Copy'}
            shortcut="mod+c"
            size={compact ? 'icon-sm' : 'sm'}
            aria-label="Copy"
            disabled={!kept}
            onClick={() => void copy()}
          >
            {copied ? <CheckIcon data-icon={compact ? undefined : 'inline-start'} /> : <CopyIcon data-icon={compact ? undefined : 'inline-start'} />}
            {!compact && (copied ? 'Copied' : 'Copy')}
          </ToolbarButton>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          {chooseChat ? (
            <AddToChatButton
              size="sm"
              driver={driver}
              busy={saving}
              disabled={!kept}
              showKey={!compact}
              menuOpen={menuOpen}
              onMenuOpenChange={setMenuOpen}
              onAdd={(target) => void save(marks, target)}
            />
          ) : (
            <Button size="sm" disabled={saving || !kept} aria-keyshortcuts={ariaShortcut('mod+enter')} onClick={() => void save()}>
              {saving && <Spinner data-icon="inline-start" />}
              {saveLabel}
              {!saving && !compact && <ButtonShortcut keys="mod+enter" />}
            </Button>
          )}
        </div>
      </div>
      {notice}

      <div ref={body} className="relative flex min-h-0 flex-1 bg-muted">
        {full ? (
          <>
            <div
              ref={scroller}
              className="min-w-0 flex-1 overflow-auto"
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            >
              <div style={{ padding: pad }}>
                <div {...stageProps} className={cn('relative mx-auto touch-none shadow-sm', cursor)} style={stageSize}>
                  {picture}
                </div>
              </div>
            </div>
            {minimap && pic && (
              <div className="flex shrink-0 justify-center border-l p-2">
                <ScreenshotMinimap
                  image={pic.image}
                  width={pic.width}
                  height={pic.height}
                  marks={shown}
                  unit={unit}
                  maxHeight={area.height - 16}
                  view={{ top: scrollTop / (stageSize.height + 2 * pad), height: Math.min(1, area.height / (stageSize.height + 2 * pad)) }}
                  onScrollTo={(f) => {
                    const el = scroller.current
                    if (el) el.scrollTop = f * el.scrollHeight - el.clientHeight / 2
                  }}
                />
              </div>
            )}
          </>
        ) : (
          pic && (
            <div
              {...stageProps}
              className={cn('absolute touch-none', current === 'image' && 'shadow-sm', cursor)}
              style={{ width: stageSize.width, height: stageSize.height, left: (area.width - stageSize.width) / 2, top: (area.height - stageSize.height) / 2 }}
            >
              {picture}
            </div>
          )
        )}
        {!pic && (
          <div className="flex flex-1 items-center justify-center">
            <Spinner />
          </div>
        )}
      </div>
    </div>
  )
}

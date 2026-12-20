import { attachedGeometry, attachedStyle, clipPath, edgesOf, intersect, liftedGeometry, liftedStyle, OVERLAY_PAD, sizedFrame, type Rect } from '../../frame/geometry'
import type { DropEffect, FrameGeometry, FrameOps } from '../../shared/frame'
import { isTextField, pressesOnEnter } from '@/chat/composer/ask-keys'
import { overlayOpen } from '@/hooks/use-overlay-open'
import { systemClient } from '@/lib/clients'
import { PageDragOut, relayRenshiDrags, type DragPlace } from './drag-relay'
import type { AppFrameHost, FrameDrag } from './frame-host'
import { UserActs, RenshiInput, type FrameFacts } from './user-acts'

/** A pane resize settles this long before the frame's viewport is put back on the window. */
const SETTLE_MS = 150

type Overlay = FrameOps['overlay']['overlay']

const rectOf = (r: DOMRect): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height })
const windowSize = () => ({ width: window.innerWidth, height: window.innerHeight })

/** The part of an element Renshi shows: its box inside every scroller or clip around it, and the window. */
export function shownRect(element: HTMLElement): Rect {
  const clips: Rect[] = [{ x: 0, y: 0, ...windowSize() }]
  for (let el = element.parentElement; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') clips.push(rectOf(el.getBoundingClientRect()))
  }
  return intersect(rectOf(element.getBoundingClientRect()), clips)
}

/** The frames on screen, for the window-wide relays below. */
const mounted = new Set<FramePlace>()
/** Keys a page sent to Renshi: never sent back to a page. */
const fromPages = new WeakSet<Event>()
/** The user's presses and keys on Renshi itself (`user-acts.ts`). */
const renshiInput = new RenshiInput()

/**
 * An app page's iframe in its place `P` (docs/adr/0007): G1 geometry and its re-sync, overlay mode (lifted over the
 * window, clipped to the page and its overlays), keys from the page, focus requests, drags both ways (`drag-relay.ts`).
 * `AppFrame` makes one per page; `host` is the frame's `AppFrameHost` once connected.
 */
export class FramePlace implements DragPlace {
  host: AppFrameHost | null = null
  inEffect: DropEffect = 'none'
  /** The page's drag out to Renshi, while it lasts: the frame is lifted over the whole window. */
  private dragOut: PageDragOut | null = null
  private dragging = false
  private parity: 0 | 1 = 0
  private overlay: Overlay = null
  /** How the open overlays lift the frame: as the page says only when the user opened them (`UserActs.lift`). */
  private lift: Overlay = null
  /** Whether the user, not the page, acted in the frame. */
  private acts = new UserActs(renshiInput)
  /** When Renshi's focus last went into the frame (`performance.now()`): the palette's "page" is the one that had it last. */
  focusedAt = -Infinity
  /** Renshi is giving the page the focus it asked for (`grantFocus`): not the user's. */
  private asking = false
  private height: number | undefined
  /** The page's own width while check_app takes its picture (`usePreviewLook`). */
  private width: number | undefined
  private settle: ReturnType<typeof setTimeout> | undefined
  private frameRequest = 0
  private shown = true
  /** A dialog, menu, popover or list of the page is open (Renshi counts it as one of its own overlays). */
  private popup = false
  /** What the last placement was made from: the same again changes nothing. */
  private placed = ''
  private sizes = new ResizeObserver(() => this.resync())
  /** Keys typed in a field of the page reach Renshi from a field (hidden): Renshi's handlers leave them alone, as today. */
  private field = document.createElement('input')

  constructor(
    readonly place: HTMLElement,
    readonly frame: HTMLIFrameElement,
    private tall: boolean,
    private onPopup: (open: boolean) => void
  ) {
    this.field.hidden = true
    this.field.tabIndex = -1
    this.field.setAttribute('aria-hidden', 'true')
    place.prepend(this.field)
    this.sizes.observe(place)
    listen()
    mounted.add(this)
  }

  get lifted() {
    return !!this.overlay || this.dragging
  }

  /** Places the iframe now; the page box's geometry goes to the frame (and is returned, for `start`). */
  sync(force = false): FrameGeometry | undefined {
    clearTimeout(this.settle)
    if (!this.shown || !this.place.isConnected) return
    const place = rectOf(this.place.getBoundingClientRect())
    if (!place.width) return
    const win = windowSize()
    // A drag out of the page lifts it over the whole window, as a modal overlay: the drag stays over its own document.
    const lift = this.width ? null : this.dragging ? { modal: true, rects: [] } : this.lift
    const shown = lift && shownRect(this.place)
    const clip = lift && shown ? (lift.modal ? 'none' : clipPath([shown, ...lift.rects], OVERLAY_PAD)) : ''
    // The overlays' rectangles only change the clip. Placing the frame again flips the parity, a pixel of the
    // viewport's height: a toast pinned to its bottom would move, be measured again, and shake without end.
    const placed = JSON.stringify([place, win, !!lift, this.height, shown, this.width])
    if (placed === this.placed && !force) {
      if (lift) this.frame.style.clipPath = clip
      return
    }
    this.placed = placed
    this.parity = this.parity ? 0 : 1
    let geometry: FrameGeometry
    if (this.width) {
      const sized = sizedFrame(place, win, this.width, this.parity)
      geometry = sized.geometry
      this.backInPlace()
      Object.assign(this.frame.style, sized.style)
    } else if (lift && shown) {
      geometry = liftedGeometry(place, shown, win, this.parity, this.tall)
      Object.assign(this.frame.style, liftedStyle(win, this.parity, clip))
      this.escapeContainment()
    } else {
      const edges = edgesOf(place, win)
      const tall = this.tall ? (this.height ?? 0) : undefined
      geometry = attachedGeometry(edges, win, this.parity, tall)
      this.backInPlace()
      Object.assign(this.frame.style, attachedStyle(edges, this.parity, tall))
    }
    this.host?.post({ type: 'geometry', geometry })
    return geometry
  }

  /**
   * Lifted, the frame must land on the window's corner, over everything of Renshi's but its overlays. An ancestor that
   * contains fixed boxes and clips its paint (a chat transcript's items, `content-visibility: auto`, and its viewport,
   * `contain: content`) keeps it inside: the frame then goes to `<body>` while lifted, moved without reloading
   * (`moveBefore`, as spares are), and back on its place after (`backInPlace`).
   */
  private escapeContainment() {
    if (this.frame.parentElement === document.body) return
    const at = this.frame.getBoundingClientRect()
    if (Math.abs(at.x) < 0.5 && Math.abs(at.y) < 0.5) return
    const body = document.body as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }
    body.moveBefore?.(this.frame, null)
  }

  private backInPlace() {
    if (this.frame.parentElement === this.place || !this.place.isConnected) return
    const place = this.place as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }
    place.moveBefore?.(this.frame, null)
  }

  /** P moved or resized: lifted, follow at once; else once it settles (the page follows P natively meanwhile). */
  resync() {
    clearTimeout(this.settle)
    if (this.lifted) this.frameRequest ||= requestAnimationFrame(() => ((this.frameRequest = 0), this.sync()))
    else this.settle = setTimeout(() => this.sync(), SETTLE_MS)
  }

  /**
   * The page's overlays (null: none open): lifted while any is, acknowledged once placed so they show. Over the whole
   * window (modal) or beyond the page's box only when the user opened them (`UserActs.lift`).
   */
  setOverlay(overlay: Overlay) {
    const was = !!this.overlay
    this.overlay = overlay
    this.lift = this.acts.lift(overlay, windowSize(), this.facts())
    if (this.popup !== !!overlay?.popup) {
      this.popup = !!overlay?.popup
      this.onPopup(this.popup)
    }
    this.sync()
    if (overlay && !was) requestAnimationFrame(() => requestAnimationFrame(() => this.host?.post({ type: 'overlayAck' })))
  }

  /**
   * The page's drag. It starts only on the user's press in this frame, on screen (`UserActs.acted`): a page cannot make
   * up a drag of its own accord, nor after a press on Renshi. Its item is already this app's (`AppFrameHost`).
   */
  drag(drag: FrameDrag) {
    if (drag.op === 'dragStart') {
      this.dragOut?.end()
      this.dragOut = this.userActed() ? new PageDragOut(this, drag, () => mounted) : null
      return
    }
    const out = this.dragOut
    if (!out) return
    if (drag.op === 'dragOver') this.host?.post({ type: 'dragAnswer', effect: out.over(drag.x, drag.y) })
    else if (drag.op === 'dragLeave') out.leave()
    else if (drag.op === 'drop') out.drop(drag.x, drag.y)
    else {
      out.end()
      this.dragOut = null
    }
  }

  setDragging(on: boolean) {
    if (this.dragging === on) return
    this.dragging = on
    this.sync()
  }

  takesDrags() {
    return this.shown && !!this.host && this.place.isConnected
  }

  /** Inside a Renshi scroller, the page's content height: P and the frame take it. */
  setHeight(height: number) {
    if (!this.tall || height === this.height) return
    this.height = height
    this.place.style.height = `${height}px`
    this.sync()
  }

  /** The page at a width of its own, whatever its place's (undefined: on its place again). */
  setWidth(width: number | undefined) {
    if (width === this.width) return
    this.width = width
    this.sync(true)
  }

  /** An <Activity> showed it again: placed at once (the pane may have changed while hidden). */
  show() {
    this.shown = true
    this.sync(true)
  }

  hide() {
    this.backInPlace()
    this.shown = false
  }

  /** Not hidden by an <Activity>. */
  get visible() {
    return this.shown
  }

  /** The page box (in the frame's coordinates) in the window's. */
  windowRect(rect: Rect): Rect {
    const at = this.frame.getBoundingClientRect()
    // Shrunk only at a width of its own (`setWidth`).
    const scale = this.width ? at.width / this.frame.offsetWidth : 1
    return { x: rect.x * scale + at.x, y: rect.y * scale + at.y, width: rect.width * scale, height: rect.height * scale }
  }

  /** The user picked one of the page's commands (⌘K): the keyboard goes into the frame, as their own act. */
  takeKeyboard() {
    this.frame.focus()
  }

  /** A page's programmatic focus(): only while Renshi's own focus is free (on its body, or already this frame). */
  grantFocus(): boolean {
    const focused = document.activeElement
    if (focused && focused !== document.body && focused !== this.frame) return false
    // The window's blur comes in the call: the page's focus, not the user's.
    this.asking = true
    try {
      this.frame.focus()
    } finally {
      this.asking = false
    }
    return true
  }

  /** What the window shows of this frame now, for `UserActs`. */
  private facts(): FrameFacts {
    return {
      shown: this.shown && !!this.host && this.place.isConnected && this.frame.checkVisibility(),
      focused: document.activeElement === this.frame,
      active: navigator.userActivation.isActive,
      now: performance.now()
    }
  }

  /** Visible to the user now: shown, connected, not under another tab. */
  onScreen(): boolean {
    return this.facts().shown
  }

  /** The keyboard is in this frame now. */
  focused(): boolean {
    return document.activeElement === this.frame
  }

  /** A key of the user's just reached the page (`UserActs.heardKey`): not the page on its own. */
  userKeyed(): boolean {
    return this.acts.heardKey(this.facts())
  }

  /** The user just pressed or typed in this frame, on screen: not the page on its own, nor a press on Renshi. */
  userActed(): boolean {
    return this.acts.acted(this.facts())
  }

  /**
   * A key the page left unprevented, for Renshi's window handlers: on the iframe (or the hidden field), never on body.
   * Only from the frame on screen the user put the focus in (`UserActs.typed`): never a hidden page's, nor a page's
   * that took the focus itself.
   */
  key({ field, ...init }: FrameOps['key']) {
    if (!this.acts.typed(this.facts())) return
    const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
    fromPages.add(event)
    ;(field ? this.field : this.frame).dispatchEvent(event)
  }

  /** Edit › Undo / Redo sent down (`editHistory`), not yet answered. */
  private historyAsked: 'undo' | 'redo' | null = null

  /** The page left Edit › Undo / Redo: the field's own in the frame (webContents' undo), only when Renshi asked. */
  history(action: 'undo' | 'redo') {
    if (this.historyAsked !== action) return
    this.historyAsked = null
    systemClient.editHistory(action)
  }

  /** SDK 1.6: a page in a chat (`AppHostProps.result`) hears none of Renshi's keys. */
  keysOff = false

  /** Visible to the user, and not where the keyboard already is. */
  private hearsRenshiKeys() {
    return !this.keysOff && this.shown && !!this.host && document.activeElement !== this.frame && this.frame.checkVisibility()
  }

  dispose() {
    mounted.delete(this)
    this.dragOut?.end()
    this.dragOut = null
    clearTimeout(this.settle)
    cancelAnimationFrame(this.frameRequest)
    this.sizes.disconnect()
    if (this.popup) this.onPopup(false)
    this.host?.dispose()
    this.host = null
    this.frame.remove()
    this.field.remove()
  }

  // ---- the relays every frame shares (one listener each on Renshi's window) ----

  static forwardKey(e: KeyboardEvent) {
    if (fromPages.has(e) || e.isComposing || !(e.target instanceof Element) || isTextField(e.target)) return
    // After Renshi's own handlers: whether one took the key goes with it.
    setTimeout(() => {
      // Renshi's overlays, not the pages' own (each holds one while open).
      if (overlayOpen([...mounted].filter((place) => place.popup).length)) return
      const { key, code, altKey, ctrlKey, metaKey, shiftKey, repeat } = e
      // Enter or Space on Renshi's focused button or link pressed it: no page's command takes it too.
      const pressed = (key === 'Enter' || key === ' ') && e.target instanceof Element && pressesOnEnter(e.target)
      for (const place of mounted) {
        if (!place.hearsRenshiKeys()) continue
        place.acts.keyed(performance.now())
        place.host?.post({ type: 'key', key, code, altKey, ctrlKey, metaKey, shiftKey, repeat, prevented: e.defaultPrevented || pressed })
      }
    })
  }

  /** Edit › Undo / Redo with the focus in a page: false when it is not in one. */
  static editHistory(action: 'undo' | 'redo'): boolean {
    for (const place of mounted) {
      if (document.activeElement !== place.frame || !place.host) continue
      place.historyAsked = action
      place.host.post({ type: 'history', action })
      return true
    }
    return false
  }

  static pressOutside(e: PointerEvent) {
    for (const place of mounted) if (place.lift && !place.lift.modal && e.target !== place.frame) place.host?.post({ type: 'outsidePress' })
  }

  /** The window resized, or a scroller scrolled: the frames it moved. */
  static moved(e: Event) {
    for (const place of mounted) if (!(e.target instanceof Node) || e.target === document || e.target.contains(place.place)) place.resync()
  }

  /** The user pressed or typed on Renshi itself (a press or key in a frame never reaches its document). */
  static renshiInput(e: Event) {
    if (e.isTrusted) renshiInput.at(performance.now())
  }

  /** Renshi's focus went into a frame: the user's (a press, Tab), or the page's own that `grantFocus` is giving. */
  static focusIn() {
    for (const place of mounted) {
      if (document.activeElement !== place.frame) continue
      place.focusedAt = performance.now()
      place.acts.focused(place.focusedAt, place.asking)
    }
  }

  static modality(pointer: boolean) {
    for (const place of mounted) place.host?.post({ type: 'modality', pointer })
  }
}

let listening = false
function listen() {
  if (listening) return
  listening = true
  window.addEventListener('pointerdown', FramePlace.renshiInput, true)
  window.addEventListener('keydown', FramePlace.renshiInput, true)
  // Focus going into a frame blurs Renshi's window, in the same task as the focus() that moved it.
  window.addEventListener('blur', FramePlace.focusIn)
  window.addEventListener('keydown', FramePlace.forwardKey)
  document.addEventListener('pointerdown', FramePlace.pressOutside, true)
  window.addEventListener('resize', FramePlace.moved)
  window.addEventListener('scroll', FramePlace.moved, true)
  relayRenshiDrags(() => mounted)
  // Renshi's focus rings (`<html data-pointer>`, lib/input-modality.ts) and the page's follow each other.
  const root = document.documentElement
  let pointer = root.hasAttribute('data-pointer')
  new MutationObserver(() => {
    if (root.hasAttribute('data-pointer') === pointer) return
    pointer = !pointer
    FramePlace.modality(pointer)
  }).observe(root, { attributes: true, attributeFilter: ['data-pointer'] })
}

/** Edit › Undo / Redo with the focus in an app's page: it goes there (false when the focus is not in one). */
export const appEditHistory = (action: 'undo' | 'redo') => FramePlace.editHistory(action)

/** The page's own input modality: Renshi's follows. */
export const pageModality = (pointer: boolean) => document.documentElement.toggleAttribute('data-pointer', pointer)

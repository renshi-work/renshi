import type { FrameOps } from '../../shared/frame'

/**
 * Whether the user, not the page, just acted in an app's frame: what lets a page send a session's first message at
 * once, drag out to Renshi, send keys to Renshi's handlers and lift its overlays over the whole window.
 *
 * Renshi's window never sees a press or key inside a frame (Chromium gives them to the frame), only their traces: the
 * frame took Renshi's focus (`document.activeElement` is the iframe), and the window's transient activation, which a
 * press or key in a frame also gives its ancestors. A page can have both without the user in it: the activation of a
 * press on Renshi (5 s), the focus by asking (`FramePlace.grantFocus`). So Renshi's own presses and keys are timed
 * (`RenshiInput`) and a focus the page asked for is told apart from one the user gave.
 */

/** Chromium's transient activation lasts this long after a press or key (its `kActivationLifespan`). */
export const ACTIVATION_MS = 5000

/** Beyond the page's box, what a page's own overlays may cover with no act of the user's: a column of toasts. */
const TOAST_COLUMN = 420

type Overlay = FrameOps['overlay']['overlay']
type Size = { width: number; height: number }

/** What Renshi's window shows of one frame now. */
export interface FrameFacts {
  /** On screen: its place shown and in the document, the iframe visible. */
  shown: boolean
  /** Renshi's focus is in it. */
  focused: boolean
  /** The window's transient activation (`navigator.userActivation.isActive`). */
  active: boolean
  /** `performance.now()`. */
  now: number
}

/** When the user last pressed or typed on Renshi's own document (one per window; a frame's input never reaches it). */
export class RenshiInput {
  last = -Infinity
  at(now: number) {
    this.last = now
  }
}

/** One frame's acts as the window sees them (`FramePlace` feeds it the facts). */
export class UserActs {
  /** When the user put Renshi's focus in the frame (a press or Tab into it), not the page. */
  private focusedAt = -Infinity
  /** The focus is the user's: given by them, or used by them since the page asked for it. */
  private userFocus = false
  /** When Renshi last relayed one of its keys to the page. */
  private keyedAt = -Infinity
  /** The overlays open now were opened by the user's act: lifted as the page says. */
  private granted = false

  constructor(private input: RenshiInput) {}

  /** Renshi's focus went into the frame: `asked`, the page's focus() that Renshi granted. */
  focused(now: number, asked: boolean) {
    this.userFocus = !asked
    if (!asked) this.focusedAt = now
  }

  /** One of Renshi's keys went to the page (`FramePlace.forwardKey`). */
  keyed(now: number) {
    this.keyedAt = now
  }

  /**
   * The user pressed or typed in the frame within the activation's life: on screen, focused, activated, and the
   * activation is not Renshi's (none of its input since the user focused the frame, or none in 5 s).
   */
  acted(facts: FrameFacts): boolean {
    if (!facts.shown || !facts.focused || !facts.active) return false
    const last = this.input.last
    const own = (this.userFocus && this.focusedAt > last) || facts.now - last >= ACTIVATION_MS
    if (own) this.userFocus = true
    return own
  }

  /** A key the page left unprevented: the user's when they put the focus in the frame on screen (Esc gives no activation). */
  typed(facts: FrameFacts): boolean {
    if (!facts.shown || !facts.focused) return false
    return this.userFocus || this.acted(facts)
  }

  /**
   * A key of the user's just reached the page: typed in it, or one of Renshi's relayed to it (`FramePlace.forwardKey`)
   * since the user's last input on Renshi, with the window's activation. What lets a page's `?` open Renshi's sheet.
   */
  heardKey(facts: FrameFacts): boolean {
    if (!facts.shown) return false
    return this.typed(facts) || (facts.active && this.keyedAt >= this.input.last)
  }

  /**
   * How the page's overlays lift its frame. Opened by the user's act in the page, or by a key of Renshi's it heard (Linear's
   * s/p/a… menus): as the page says, until none is open. Otherwise never modal, and beyond the page's box only as much
   * as a column of toasts: a page cannot cover Renshi's window of its own accord. Its tooltips and toasts show as before.
   */
  lift(overlay: Overlay, window: Size, facts: FrameFacts): Overlay {
    if (!overlay || !(overlay.modal || overlay.popup)) this.granted = false
    else if (!this.granted) this.granted = this.acted(facts) || (facts.active && this.keyedAt >= this.input.last)
    if (!overlay || this.granted) return overlay
    const area = overlay.rects.reduce((sum, r) => sum + visibleArea(r, window), 0)
    return { modal: false, popup: overlay.popup, rects: area <= TOAST_COLUMN * window.height ? overlay.rects : [] }
  }
}

function visibleArea(r: { x: number; y: number; width: number; height: number }, window: Size) {
  const width = Math.min(r.x + r.width, window.width) - Math.max(r.x, 0)
  const height = Math.min(r.y + r.height, window.height) - Math.max(r.y, 0)
  return width > 0 && height > 0 ? width * height : 0
}

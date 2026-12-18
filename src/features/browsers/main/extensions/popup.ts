import type { WebContents } from 'electron'
import type { Rect } from '../../../../shared/core/workspace'
import type { ExtensionId } from '../../shared'

/**
 * An extension's action popup: the library's `PopupView` (not in its exported types), a frameless native window of
 * its own under the toolbar icon. What Renshi uses of it.
 */
export interface PopupLike {
  readonly extensionId: string
  browserWindow?: {
    isDestroyed(): boolean
    isVisible(): boolean
    show(): void
    once(event: 'closed', listener: () => void): unknown
  }
  whenReady(): Promise<void>
  isDestroyed(): boolean
  setSize(size: { width: number; height: number }): void
  destroy(): void
}

/**
 * Workaround (the POC's, kept on purpose): the library shows its popup once the page reports a preferred size, which a
 * hidden window on macOS never does (it stayed hidden at 25×25). When none came this long after the page loaded, the
 * popup is shown at this fixed size, still under its icon. Wave 2's popup check, with 1Password, catches its breakage.
 */
export const FIXED_POPUP_SIZE = { width: 380, height: 560 } as const
export const PREFERRED_SIZE_WAIT_MS = 800

/** Shows a popup that never got a preferred size at `FIXED_POPUP_SIZE` (see it). True when it did. */
export function showAtFixedSize(popup: PopupLike): boolean {
  const win = popup.browserWindow
  if (popup.isDestroyed() || !win || win.isDestroyed() || win.isVisible()) return false
  popup.setSize(FIXED_POPUP_SIZE)
  // Private in the library's types: it places the window under the anchor for its new size.
  ;(popup as unknown as { updatePosition?: () => void }).updatePosition?.()
  win.show()
  return true
}

/** The icon's rect in the renderer's CSS px, as window points (× the app's zoom), as `BrowserViews` places pages. */
export function anchorInWindow(anchor: Rect, zoom: number): Rect {
  return { x: anchor.x * zoom, y: anchor.y * zoom, width: anchor.width * zoom, height: anchor.height * zoom }
}

/**
 * A press on the icon of the popup open closes it. The library closes a popup when it loses focus, on the press
 * itself (mousedown), so the click that follows finds none open: within this long of a popup closing by itself, a click
 * on its icon over the same tab only closes (`Popups.closedJustNow`), never opens it again.
 */
export const TOGGLE_CLOSE_MS = 500

/** The popup open now, and for which identity and tab. */
export interface OpenPopup {
  identity: string
  /** The tab it was opened over from the toolbar; null for one the extension opened itself. */
  tab: WebContents | null
  id: ExtensionId
  popup: PopupLike
}

/**
 * One popup at a time, app-wide: a new one closes the open one; it closes on `close` (a Renshi menu or dialog opened,
 * its browser hidden or off screen) and by itself when it loses focus (the library's). `changed` hears it open and close.
 */
export class Popups {
  private current: OpenPopup | null = null
  /** The popup `activateClick` is about to make: the library tells it synchronously (`browser-action-popup-created`). */
  private expected: { identity: string; tab: WebContents } | null = null
  /** The popups `close` closed (Renshi's doing): any other closed by itself (lost focus, `window.close()`). */
  private closedByUs = new WeakSet<OpenPopup>()
  /** The last popup that closed by itself, and when. */
  private lastSelfClosed: { tab: WebContents | null; id: ExtensionId; at: number } | null = null

  constructor(
    private changed: (identity: string) => void,
    private options: { fixedSizeFallback: boolean; wait?: (ms: number) => Promise<void>; now?: () => number }
  ) {}

  get open(): OpenPopup | null {
    if (this.current && this.current.popup.isDestroyed()) this.current = null
    return this.current
  }

  /**
   * The extension's popup over this tab closed by itself less than `TOGGLE_CLOSE_MS` ago (the press on its icon took
   * its focus): the click is a close, not an open. Answers once.
   */
  closedJustNow(tab: WebContents, id: ExtensionId): boolean {
    const last = this.lastSelfClosed
    if (!last || last.tab !== tab || last.id !== id || this.now() - last.at > TOGGLE_CLOSE_MS) return false
    this.lastSelfClosed = null
    return true
  }

  private now() {
    return (this.options.now ?? Date.now)()
  }

  /** A popup's window closed: one Renshi did not close closed by itself (the time is kept for `closedJustNow`). */
  private ended(open: OpenPopup) {
    if (this.closedByUs.has(open)) return
    this.closedByUs.add(open)
    this.lastSelfClosed = { tab: open.tab, id: open.id, at: this.now() }
  }

  /** The extension's popup is open for this tab. */
  isOpen(tab: WebContents, id: ExtensionId): boolean {
    const open = this.open
    return !!open && open.tab === tab && open.id === id
  }

  /** The id of the extension whose popup is open over this tab. */
  openOver(tab: WebContents | null): ExtensionId | undefined {
    const open = this.open
    return open && tab && open.tab === tab ? open.id : undefined
  }

  /** Runs `activate` (the library's `activateClick`), giving the popup it makes, if any, to `identity` and `tab`. */
  opening(identity: string, tab: WebContents, activate: () => void) {
    this.expected = { identity, tab }
    try {
      activate()
    } finally {
      this.expected = null
    }
  }

  /**
   * The library made a popup (`browser-action-popup-created`): one `opening` asked for, or one the extension opened
   * itself (`chrome.action.openPopup`, over no tab of ours).
   */
  created(popup: PopupLike, identity: string) {
    if (this.current && this.current.popup !== popup) this.close()
    const open: OpenPopup = { identity: this.expected?.identity ?? identity, tab: this.expected?.tab ?? null, id: popup.extensionId, popup }
    this.current = open
    popup.browserWindow?.once('closed', () => {
      this.ended(open)
      if (this.current === open) this.current = null
      this.changed(open.identity)
    })
    this.changed(open.identity)
    if (this.options.fixedSizeFallback) void this.fallback(popup)
  }

  close() {
    const open = this.current
    this.current = null
    if (!open || open.popup.isDestroyed()) return
    this.closedByUs.add(open)
    open.popup.destroy()
  }

  private async fallback(popup: PopupLike) {
    try {
      await popup.whenReady()
    } catch {
      return
    }
    await (this.options.wait ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))))(PREFERRED_SIZE_WAIT_MS)
    showAtFixedSize(popup)
  }
}

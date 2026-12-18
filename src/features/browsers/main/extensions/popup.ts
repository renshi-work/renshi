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

  constructor(
    private changed: (identity: string) => void,
    private options: { fixedSizeFallback: boolean; wait?: (ms: number) => Promise<void> }
  ) {}

  get open(): OpenPopup | null {
    if (this.current && this.current.popup.isDestroyed()) this.current = null
    return this.current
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
      if (this.current === open) this.current = null
      this.changed(open.identity)
    })
    this.changed(open.identity)
    if (this.options.fixedSizeFallback) void this.fallback(popup)
  }

  close() {
    const open = this.current
    this.current = null
    if (open && !open.popup.isDestroyed()) open.popup.destroy()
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

import type { BrowserWindow, WebContentsView } from 'electron'
import type { Rect } from '../../../shared/core/workspace'
import type { BrowserTabs } from './browser-tabs'

/** A browser the window holds views for, and whether it is the one on screen. */
export interface ViewSource {
  tabs: BrowserTabs | null
  /** Its session is the active one and it is that session's active chat. */
  onScreen: boolean
}

/**
 * Places the embedded browsers' native views in the app window.
 *
 * Every tab of every browser stays attached to the window so background tabs keep rendering
 * (screenshots of detached views come back blank). The tab on screen is on top; all share the
 * bounds of the renderer's browser panel.
 */
export class BrowserViews {
  private bounds: Rect | null = null
  private devtoolsBounds: Rect | null = null
  private hidden = false

  constructor(
    private win: BrowserWindow,
    private host: {
      /** Every browser that may have views. */
      sources(): Iterable<ViewSource>
      /** A session is shown (otherwise every view is hidden). */
      anyActive(): boolean
      /** The views were placed again (shown, hidden, raised, moved): what floats over a page follows (an extension's popup). */
      laidOut?(): void
    }
  ) {}

  /** The app window the views are in: an extension's popups belong to it (main/extensions). */
  get window(): BrowserWindow {
    return this.win
  }

  /** A new tab's view goes under everything; `raise` brings the active one up. */
  attach(view: WebContentsView) {
    if (this.win.isDestroyed()) return
    this.win.contentView.addChildView(view, 0)
    this.layout()
  }

  /** Brings a view above its siblings (the caller checks that it belongs on screen). */
  raise(view: WebContentsView) {
    if (this.win.isDestroyed()) return
    // Re-adding an attached view raises it above its siblings.
    this.win.contentView.addChildView(view)
    this.layout()
  }

  detach(view: WebContentsView) {
    if (this.win.isDestroyed()) return
    try {
      this.win.contentView.removeChildView(view)
    } catch {
      /* the view was already torn down with its page */
    }
  }

  /** A tab's DevTools view opened or closed. Only the shown tab's is ever visible. */
  setDevtoolsView(view: WebContentsView, open: boolean) {
    if (this.win.isDestroyed()) return
    if (open) this.win.contentView.addChildView(view)
    else {
      try {
        this.win.contentView.removeChildView(view)
      } catch {
        /* already gone */
      }
    }
    this.layout()
  }

  layout() {
    // The renderer reports CSS pixels; native views are placed in window points, which differ once the app is zoomed (View › Zoom).
    const zoom = this.win.isDestroyed() ? 1 : this.win.webContents.getZoomFactor()
    const place = (view: WebContentsView, rect: Rect) =>
      view.setBounds({
        x: Math.round(rect.x * zoom),
        y: Math.round(rect.y * zoom),
        width: Math.max(0, Math.round(rect.width * zoom)),
        height: Math.max(0, Math.round(rect.height * zoom))
      })
    const show = !!this.bounds && this.host.anyActive() && !this.hidden
    for (const { tabs, onScreen } of this.host.sources()) {
      const active = tabs?.active
      for (const tab of tabs?.all ?? []) {
        tab.view.setVisible(show)
        if (this.bounds) place(tab.view, this.bounds)
        const devtools = tab.devtoolsView
        if (devtools) {
          // DevTools belong to their tab: only the shown tab's are.
          devtools.setVisible(show && !!this.devtoolsBounds && onScreen && tab === active)
          if (this.devtoolsBounds) place(devtools, this.devtoolsBounds)
        }
      }
    }
    this.host.laidOut?.()
  }

  setBounds(rect: Rect | null) {
    this.bounds = rect
    this.layout()
  }

  setDevtoolsBounds(rect: Rect | null) {
    this.devtoolsBounds = rect
    this.layout()
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden
    this.layout()
  }

  /** Forgets what the interface had placed: every view is hidden, still attached, until bounds come again. */
  reset() {
    this.bounds = null
    this.devtoolsBounds = null
    this.hidden = false
    this.layout()
  }

  /** The native views on screen now, bottom first: the shown tab's page, then its DevTools when open (Send feedback's screenshot). */
  visibleViews(): WebContentsView[] {
    if (!this.bounds || this.hidden || this.win.isDestroyed() || !this.host.anyActive()) return []
    for (const { tabs, onScreen } of this.host.sources()) {
      const active = onScreen ? tabs?.active : undefined
      if (!active) continue
      const devtools = this.devtoolsBounds ? active.devtoolsView : undefined
      return devtools ? [active.view, devtools] : [active.view]
    }
    return []
  }

  /** JPEG data URL of the active tab's page (or its DevTools), shown while the view is hidden. */
  async snapshot(tabs: BrowserTabs | null | undefined, target: 'page' | 'devtools' = 'page'): Promise<string | null> {
    const browser = tabs?.active
    const view = target === 'devtools' ? browser?.devtoolsView : browser?.view
    if (!view || view.webContents.isDestroyed()) return null
    try {
      const image = await view.webContents.capturePage()
      return image.isEmpty() ? null : `data:image/jpeg;base64,${image.toJPEG(85).toString('base64')}`
    } catch {
      return null
    }
  }
}

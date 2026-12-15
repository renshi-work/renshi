import type { CaptureLayer, WindowCapture } from '../shared'

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The window and the native views drawn over it (Electron's `capturePage`, PNG bytes; null when it came back empty). */
export interface CaptureHost {
  window(): { capture(): Promise<Uint8Array | null>; size: { width: number; height: number } } | null
  /** The native views on screen now (the browser tab shown, its DevTools), bottom first, in window points. */
  visibleViews(): Array<{ capture(): Promise<Uint8Array | null>; bounds: Rect }>
}

/**
 * The window as the user sees it: the page's own picture has holes where native views sit (a browser's page, its
 * DevTools), so each is captured too and laid over it where it is. A view that cannot be captured is left out.
 */
export async function captureWindow(host: CaptureHost): Promise<WindowCapture> {
  const win = host.window()
  if (!win) throw new Error('The window is closed.')
  const base = await win.capture()
  if (!base) throw new Error('The window could not be captured.')
  const layers: CaptureLayer[] = []
  for (const view of host.visibleViews()) {
    if (view.bounds.width <= 0 || view.bounds.height <= 0) continue
    const png = await view.capture().catch(() => null)
    if (png) layers.push({ png, ...view.bounds })
  }
  return { base, width: win.size.width, height: win.size.height, layers }
}

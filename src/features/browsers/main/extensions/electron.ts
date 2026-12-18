import { BrowserWindow, nativeImage, session as electronSession, type BaseWindow, type Session } from 'electron'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'

/**
 * The calls the extensions make on Electron outside a session's own methods, in one place so the runtime, the installer
 * and the walls are tested in Node on fakes (`vi.mock('./electron')`), as `main/electron.ts` does for the browsers.
 * B and C add theirs in files of their own when they need more.
 */

/** The Electron session of a partition (an identity's `persist:renshi-identity-<id>`). */
export function partitionSession(partition: string): Session {
  return electronSession.fromPartition(partition)
}

/**
 * electron-chrome-extensions (pinned 4.10.0), imported when an identity first loads an extension: until then nothing
 * of it runs, and its module-level `crx` scheme registration stays out of launches with no extension.
 */
export async function chromeExtensionsLibrary(): Promise<typeof ElectronChromeExtensions> {
  const { ElectronChromeExtensions } = await import('electron-chrome-extensions')
  return ElectronChromeExtensions
}

/** A PNG as a data URL no larger than `max` px a side (the renderer's CSP allows only `data:` images); undefined when empty. */
export function pngDataUrl(png: Uint8Array, max: number): string | undefined {
  let image = nativeImage.createFromBuffer(Buffer.from(png))
  if (image.isEmpty()) return undefined
  const { width, height } = image.getSize()
  if (width > max || height > max) {
    const scale = max / Math.max(width, height)
    image = image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' })
  }
  return image.toDataURL()
}

/** The app's zoom in a window: the renderer's CSS px × this = the window's points (as `BrowserViews` places pages). */
export function windowZoom(win: BaseWindow): number {
  if (win.isDestroyed() || !(win instanceof BrowserWindow)) return 1
  return win.webContents.getZoomFactor()
}

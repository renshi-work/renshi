import { join } from 'node:path'
import { app, protocol, type BrowserWindow } from 'electron'
import { HOST_BUNDLE, SCHEMA_BUNDLE } from './server/host-bundle'
import { unpackedPath } from './server/process'
import { APP_FRAME_SCHEME, FRAME_DEV_URL_ENV } from './frame-protocol'

/** Where the apps keep things on this computer, and Renshi's own facts: the only file of the feature that reads Electron. */

/** Renshi's data folder (`<userData>`): the apps' data, packages, repositories and sources live under it. */
export const userData = () => app.getPath('userData')
/** The user's home folder (their git configuration). */
export const homeDir = () => app.getPath('home')
/** Renshi's version, told to the connectors' MCP servers. */
export const appVersion = () => app.getVersion()
/** The apps that ship with Renshi (`resources/apps`). */
export const includedAppsDir = () => (app.isPackaged ? join(process.resourcesPath, 'apps') : join(app.getAppPath(), 'resources', 'apps'))

/** The apps' server host, next to main's bundle (`out/main`), a real file outside the asar in a packaged build. */
export const serverHostEntry = () => unpackedPath(join(app.getAppPath(), 'out', 'main', HOST_BUNDLE))
/** The schema child's entry (Drizzle Kit on schema.ts), beside it. */
export const schemaHostEntry = () => unpackedPath(join(app.getAppPath(), 'out', 'main', SCHEMA_BUNDLE))

/** A picture of part of a window, in CSS px of its page (its zoom applied). */
export async function captureWindow(win: BrowserWindow | null, rect: { x: number; y: number; width: number; height: number }): Promise<Buffer | undefined> {
  if (!win) return undefined
  const zoom = win.webContents.getZoomFactor()
  const image = await win.webContents.capturePage({
    x: Math.round(rect.x * zoom),
    y: Math.round(rect.y * zoom),
    width: Math.round(rect.width * zoom),
    height: Math.round(rect.height * zoom)
  })
  return image.isEmpty() ? undefined : image.toPNG()
}

// ---- app pages' frames (`renshi-app://`, frame-protocol.ts) ----

/** The built renderer, whose files the frames' kit host serves. */
export const rendererDir = () => join(app.getAppPath(), 'out', 'renderer')
/** The frame's own dev server in `pnpm dev` (frame-bundle.ts starts it with the renderer's), else undefined. */
export const frameDevServer = () => (app.isPackaged ? undefined : process.env[FRAME_DEV_URL_ENV])

/** Serves `renshi-app://` on the window's session only (as `renshi-artifact`). */
export const handleAppFrames = (serve: (request: Request) => Promise<Response>) => protocol.handle(APP_FRAME_SCHEME, serve)

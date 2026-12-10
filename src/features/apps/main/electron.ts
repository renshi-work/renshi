import { join } from 'node:path'
import { app, protocol, session, type BrowserWindow, type WebContents, type WebFrameMain } from 'electron'
import { HOST_BUNDLE, SCHEMA_BUNDLE } from './server/host-bundle'
import { unpackedPath } from './server/process'
import { APP_FRAME_SCHEME, defaultPermission, FRAME_DEV_URL_ENV, frameNavigationAllowed, framePermissionAllowed } from './frame-protocol'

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

/**
 * Serves `renshi-app://` on the window's session only (as `renshi-artifact`), and gives app frames only the permissions
 * frame-protocol.ts names; every other page of that session gets Electron's own answers, as with no handler.
 */
export function handleAppFrames(serve: (request: Request) => Promise<Response>) {
  protocol.handle(APP_FRAME_SCHEME, serve)
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(framePermissionAllowed(permission, details.requestingUrl) ?? defaultPermission(permission))
  )
  ses.setPermissionCheckHandler(
    (_contents, permission, origin, details) => framePermissionAllowed(permission, origin, details.requestingUrl) ?? defaultPermission(permission)
  )
}

/** The window's frames: an app's page loads only where Renshi puts it and never leaves its origin (`frameNavigationAllowed`). */
export function guardAppFrames(contents: WebContents) {
  // A frame gone meanwhile throws on these.
  const urlOf = (frame: WebFrameMain | null | undefined) => {
    try {
      return frame?.url
    } catch {
      return undefined
    }
  }
  const isMain = (frame: WebFrameMain | undefined) => {
    try {
      return !!frame && frame.parent === null
    } catch {
      return false
    }
  }
  const check = (details: { url: string; isMainFrame: boolean; frame: WebFrameMain | null; initiator?: WebFrameMain | null; preventDefault(): void }) => {
    const initiator = details.initiator ?? undefined
    const allowed = frameNavigationAllowed({
      url: details.url,
      isMainFrame: details.isMainFrame,
      frameUrl: urlOf(details.frame),
      initiatorUrl: urlOf(initiator),
      byMainFrame: isMain(initiator)
    })
    if (!allowed) details.preventDefault()
  }
  contents.on('will-frame-navigate', check)
  contents.on('will-redirect', check)
}

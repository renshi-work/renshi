import { join } from 'node:path'
import { app, BrowserWindow, dialog, protocol, shell } from 'electron'
import type { PageFilesHost } from './files/handed-files'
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

// ---- SDK 1.4's files (files/handed-files.ts) ----

/** The window the user just pressed in, else Renshi's: the dialogs sit on it. */
const dialogWindow = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => !w.isDestroyed()) ?? null

/** Renshi's Save and folder dialogs, starting in Downloads, and the computer's app for a file. */
export const pageFiles: PageFilesHost = {
  askSavePath: async (name) => {
    const options = { defaultPath: join(app.getPath('downloads'), name) }
    const win = dialogWindow()
    const { canceled, filePath } = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    return canceled || !filePath ? null : filePath
  },
  askFolder: async (count) => {
    const options = {
      title: count === 1 ? 'Save the file' : `Save ${count} files`,
      buttonLabel: 'Save here',
      defaultPath: app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>
    }
    const win = dialogWindow()
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return canceled || !filePaths[0] ? null : filePaths[0]
  },
  openPath: async (path) => {
    const error = await shell.openPath(path)
    if (error) throw new Error(`Could not open it: ${error}`)
  }
}

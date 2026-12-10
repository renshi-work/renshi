import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, clipboard, ipcMain } from 'electron'
import type { Rect } from '../../../shared/core/workspace'
import { DEV_FEEDBACK_CHANNELS } from '../shared'

/**
 * Main side of the development-only UI feedback widget: screenshots of the app
 * window and the files a batch of notes is saved to, in `<repo>/.dev-feedback/`
 * (gitignored). Only loaded by `pnpm dev`: src/main/index.ts imports it dynamically behind
 * `import.meta.env.DEV`.
 */
export function registerDevFeedbackIpc(): void {
  if (app.isPackaged) return
  // `electron-vite dev` starts Electron on the repo root, so that is the app path.
  const dir = join(app.getAppPath(), '.dev-feedback')

  const write = async (file: string, data: string | Uint8Array) => {
    await mkdir(dir, { recursive: true })
    const path = join(dir, file)
    await writeFile(path, data)
    return path
  }

  ipcMain.handle(DEV_FEEDBACK_CHANNELS.capture, async (event, rect: Rect | null) => {
    const area = rect && {
      x: Math.max(0, Math.round(rect.x)),
      y: Math.max(0, Math.round(rect.y)),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height))
    }
    const image = area ? await event.sender.capturePage(area) : await event.sender.capturePage()
    return image.toPNG()
  })

  ipcMain.handle(DEV_FEEDBACK_CHANNELS.saveImage, (_event, name: string, png: Uint8Array) => {
    if (!/^[\w-]+$/.test(name)) throw new Error(`Invalid screenshot name: ${name}`)
    return write(`${name}.png`, png)
  })

  ipcMain.handle(DEV_FEEDBACK_CHANNELS.saveBatch, (_event, number: number, markdown: string) => {
    if (!Number.isInteger(number) || number < 1) throw new Error(`Invalid batch number: ${number}`)
    return write(`batch-${number}.md`, markdown)
  })

  ipcMain.handle(DEV_FEEDBACK_CHANNELS.copy, (_event, text: string) => clipboard.writeText(String(text)))
}

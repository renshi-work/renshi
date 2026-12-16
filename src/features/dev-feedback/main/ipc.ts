import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { app, clipboard, ipcMain, net } from 'electron'
import { git } from '../../../main/platform/git'
import type { Rect } from '../../../shared/core/workspace'
import { DEV_FEEDBACK_CHANNELS, type LinearTicket } from '../shared'
import { linearConnect, linearOptions, linearPush, type LinearDeps } from './linear'

const FOLDER = '.dev-feedback'
const KEY_ID = 'linear'

/** Core's `secretStore`: where the Linear API key is kept. */
export interface DevFeedbackSecrets {
  get(id: string): string | undefined
  set(id: string, secret: string | null): void
}

/**
 * Main side of the development-only UI feedback widget: screenshots of the app
 * window, the files a batch of notes is saved to, in `<repo>/.dev-feedback/`
 * (gitignored), and the tickets it is pushed to Linear as. Only loaded by `pnpm dev`: src/main/index.ts imports it dynamically behind
 * `import.meta.env.DEV`.
 */
export function registerDevFeedbackIpc(secrets: DevFeedbackSecrets): void {
  if (app.isPackaged) return
  // `electron-vite dev` starts Electron on the repo root, so that is the app path.
  const dir = join(app.getAppPath(), FOLDER)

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

  const linear: LinearDeps = {
    fetch: (url, init) => net.fetch(url, init as RequestInit),
    key: { get: () => secrets.get(KEY_ID), set: (key) => secrets.set(KEY_ID, key) },
    readScreenshot: async (path) => {
      // Only what `saveImage` writes. Another checkout's too: the notes are shared by every `pnpm dev`.
      if (basename(dirname(path)) !== FOLDER || extname(path) !== '.png') throw new Error(`Not a screenshot of the feedback widget: ${path}`)
      try {
        return await readFile(path)
      } catch {
        // Its checkout was removed: the note goes without its picture.
        return undefined
      }
    },
    revision: async () => {
      try {
        const [branch, commit] = await Promise.all([git(app.getAppPath(), ['branch', '--show-current']), git(app.getAppPath(), ['rev-parse', '--short', 'HEAD'])])
        return `${branch || 'a detached HEAD'} at ${commit}`
      } catch {
        return undefined
      }
    }
  }
  ipcMain.handle(DEV_FEEDBACK_CHANNELS.linearOptions, () => linearOptions(linear))
  ipcMain.handle(DEV_FEEDBACK_CHANNELS.linearConnect, (_event, key: string) => linearConnect(linear, String(key)))
  ipcMain.handle(DEV_FEEDBACK_CHANNELS.linearPush, (_event, ticket: LinearTicket) => linearPush(linear, ticket))
}

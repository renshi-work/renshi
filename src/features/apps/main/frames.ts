import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { errorMessage } from '../../../shared/core/errors'
import { appKey, appOfKey, type AppBuild, type AppSource } from '../shared'
import { buildApp } from './apps'
import { confinedPreview } from './server/server'
import { servePageFile } from './files/page-files'
import { frameDevServer, handleAppFrames, rendererDir } from './electron'
import { APP_FRAME_SCHEME, FRAME_DIR, FRAME_ENTRY, frameAssets, frameHost, serveAppFrame, type FrameAssets, type FrameServerHost, type ManifestChunk } from './frame-protocol'

/**
 * The app pages' frames at work (frame-protocol.ts has the rules): which app each holder host is, the build its
 * `app.js` serves, and the kit's files (the built renderer, or the dev server in `pnpm dev`).
 */

/** Holder host → `appKey`: a host serves only an app the window asked a frame for. */
const holders = new Map<string, string>()
/** The build each app's window last got (`apps.build`): its frame's `app.js` is that one. */
const builds = new Map<string, AppBuild>()

/** Where a frame of this app's page loads (`apps.frameUrl`). */
export function appFrameUrl(source: AppSource, theme: 'dark' | 'light'): string {
  const key = appKey(source)
  const host = frameHost(key)
  holders.set(host, key)
  return `${APP_FRAME_SCHEME}://${host}/frame.html?theme=${theme}`
}

/** Keeps the build the window got, for the app's frames; returns it. */
export function rememberBuild(source: AppSource, build: AppBuild): AppBuild {
  builds.set(appKey(source), build)
  return build
}

const KIT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.json': 'application/json'
}

async function kitFile(path: string, search: string): Promise<Response | undefined> {
  const dev = frameDevServer()
  if (dev) {
    try {
      const res = await fetch(new URL(path + search, dev))
      return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'text/javascript' } })
    } catch {
      return undefined
    }
  }
  const type = KIT_TYPES[extname(path)]
  const root = rendererDir()
  const file = resolve(root, `.${path}`)
  if (!type || !file.startsWith(root + sep)) return undefined
  try {
    return new Response(await readFile(file), { headers: { 'content-type': type } })
  } catch {
    return undefined
  }
}

let built: FrameAssets | undefined
async function assets(): Promise<FrameAssets> {
  // The frame's dev server (its root the repository's) serves the entry by its path, and Renshi's stylesheet through it.
  if (frameDevServer()) return { scripts: [`/${FRAME_ENTRY}`], styles: [] }
  if (built) return built
  const manifest = async (dir: string) => JSON.parse(await readFile(join(dir, '.vite', 'manifest.json'), 'utf8')) as Record<string, ManifestChunk>
  return (built = frameAssets(await manifest(rendererDir()), await manifest(join(rendererDir(), FRAME_DIR))))
}

const frameBuild = async (key: string) => builds.get(key) ?? rememberBuild(appOfKey(key), await buildApp(appOfKey(key)))

/** Serves `renshi-app://` and its permissions (at ready, before the window). */
export function serveAppFrames() {
  const host: FrameServerHost = {
    kitFile,
    assets,
    holder: (name: string) => holders.get(name),
    build: frameBuild,
    file: servePageFile,
    get dev() {
      return !!frameDevServer()
    },
    get devServer() {
      return frameDevServer()
    },
    confined: (key) => confinedPreview(appOfKey(key))
  }
  handleAppFrames((request) =>
    serveAppFrame(request, host).catch(
      (err: unknown) => new Response(errorMessage(err), { status: 500, headers: { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' } })
    )
  )
}

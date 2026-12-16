import { createHash } from 'node:crypto'

/**
 * `renshi-app://`, where an app's page runs in its own frame (docs/adr/0007): the rules, kept free of Electron
 * (electron.ts registers them, frames.ts gives them the files and builds).
 * - `kit.apps.renshi` serves the frame's code (React, the UI kit, the runtime): the built renderer, or the dev server's
 *   modules in `pnpm dev`, with CORS for the app hosts (their module scripts and fonts come from here).
 * - `<holder>.apps.renshi` (one origin per running app, `frameHost`) serves the frame's page, `app.js`, `app.css` and, under
 *   `files/`, the app's own pictures, videos and sounds (`fileUrl`).
 * Every host is one site (`apps.renshi`), so all app frames share one renderer process, apart from the window's.
 */

export const APP_FRAME_SCHEME = 'renshi-app'
/**
 * Registered in the same `protocol.registerSchemesAsPrivileged` call as `renshi-artifact` (it may be called once).
 * `stream`: a video plays and seeks (Chromium's media loader takes ranges of streaming schemes only).
 * `corsEnabled`: the holder's module script from the kit host is refused without it. `codeCache` needs `standard`.
 */
export const APP_FRAME_PRIVILEGES = { standard: true, secure: true, supportFetchAPI: true, codeCache: true, corsEnabled: true, stream: true } as const

const DOMAIN = 'apps.renshi'
export const KIT_HOST = `kit.${DOMAIN}`
const KIT_ORIGIN = `${APP_FRAME_SCHEME}://${KIT_HOST}`
const HOLDER_HOST = /^[0-9a-f]{32}\.apps\.renshi$/

/** The host of an app's frames (by `appKey`): a hash, so any key makes a valid name, and the same one each launch. */
export const frameHost = (key: string) => `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.${DOMAIN}`

/**
 * The origin of a `renshi-app:` address, or undefined. Node's URL keeps a non-special scheme's host as written and gives
 * it no origin, where Chromium (a standard scheme) lowercases it: so it is worked out here.
 */
export function appFrameOrigin(url: string | undefined): string | undefined {
  if (!url?.toLowerCase().startsWith(`${APP_FRAME_SCHEME}:`)) return undefined
  try {
    const host = new URL(url).host.toLowerCase()
    return host ? `${APP_FRAME_SCHEME}://${host}` : undefined
  } catch {
    return undefined
  }
}

const holderOrigin = (origin: string | null | undefined) => {
  const own = appFrameOrigin(origin ?? undefined)
  return own && own === origin?.toLowerCase().replace(/\/$/, '') && HOLDER_HOST.test(own.slice(APP_FRAME_SCHEME.length + 3)) ? own : undefined
}

// ---- the page's powers ---------------------------------------------------------------------------------------------

/**
 * The page's Content-Security-Policy: its own scripts and the kit's, no inline script; images from the web as Renshi's
 * window takes them, and its own files' pictures, videos and sounds (`'self'`: `fileUrl`); requests go through Renshi (main), so `connect-src` is only the WebSocket a page may open today
 * (`frameCsp`: none for a preview the user did not allow).
 */
export const FRAME_CSP = [
  "default-src 'none'",
  `script-src 'self' ${KIT_ORIGIN}`,
  `style-src 'self' ${KIT_ORIGIN} 'unsafe-inline'`,
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  `font-src ${KIT_ORIGIN}`,
  'connect-src ws:',
  'worker-src blob:',
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ')

/**
 * The CSP of a holder's page. A preview the user did not allow (`confined`, check_app's question) opens no WebSocket:
 * `ws:` reaches this computer's and its network's services, which its requests through main may not (`refuseLocal`).
 * In `pnpm dev`, the frame's dev server's socket only (`devServer`, its URL: Vite's client in the frame).
 */
export function frameCsp(confined: boolean, devServer?: string): string {
  if (!confined) return FRAME_CSP
  const socket = devServer ? `ws://${new URL(devServer).host}` : "'none'"
  return FRAME_CSP.replace(/connect-src [^;]*/, `connect-src ${socket}`)
}

/** What a page may be granted (with the iframe's `allow`): the clipboard and fullscreen, nothing else (exception 3). */
export const APP_FRAME_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen'])

/**
 * A permission request or check: whether an app frame gets it, or undefined when it is not one (Electron's own answer
 * then, as before any handler: `defaultPermission`). Either address may be the one Electron has for the frame.
 */
export function framePermissionAllowed(permission: string, ...urls: (string | undefined)[]): boolean | undefined {
  return urls.some((url) => appFrameOrigin(url)) ? APP_FRAME_PERMISSIONS.has(permission) : undefined
}

/** Electron's answer with no handler set: every request and check granted, but a synchronous clipboard read. */
export const defaultPermission = (permission: string) => permission !== 'deprecated-sync-clipboard-read'

/** A navigation in the window (Electron's `will-frame-navigate`, `will-redirect`). */
export interface FrameNavigation {
  url: string
  isMainFrame: boolean
  /** The frame's address before it, when Electron still has the frame. */
  frameUrl?: string
  /** The address of the frame that started it, when one did. */
  initiatorUrl?: string
  /** Renshi's own document started it (the parent setting an iframe's `src`). */
  byMainFrame: boolean
}

/**
 * Whether a navigation may go on. Only `renshi-app:` frames are ruled here (the main frame has `will-navigate`, artifact
 * frames go on as before):
 * - a frame loads an app's page only when Renshi's document starts it, or when it moves within that page's own origin;
 * - a frame on an app's page navigates only within its origin, and an app's page navigates no other frame.
 * So a page never moves onto another app's origin (its storage, its siblings), and an artifact never frames an app.
 */
export function frameNavigationAllowed(nav: FrameNavigation): boolean {
  if (nav.isMainFrame || nav.byMainFrame) return true
  const target = appFrameOrigin(nav.url)
  const current = appFrameOrigin(nav.frameUrl)
  const initiator = appFrameOrigin(nav.initiatorUrl)
  const within = (origin: string | undefined) => origin !== undefined && origin === target
  if (current && !within(current)) return false
  if (initiator && !(within(initiator) && current === initiator)) return false
  if (target && !(within(current) && within(initiator))) return false
  return true
}

// ---- the page ------------------------------------------------------------------------------------------------------

/** The frame's code on the kit host, as absolute paths there. */
export interface FrameAssets {
  scripts: string[]
  styles: string[]
}

/** One entry of Vite's build manifest (`.vite/manifest.json`). */
export interface ManifestChunk {
  file: string
  src?: string
  isEntry?: boolean
  imports?: string[]
  css?: string[]
}

/** The frame's entry (its own build, frame-bundle.ts), from the repository's root. */
export const FRAME_ENTRY = 'src/features/apps/frame/main.ts'
/** Where the frame's dev server is in `pnpm dev` (frame-bundle.ts sets it for main, `frameDevServer`). */
export const FRAME_DEV_URL_ENV = 'RENSHI_FRAME_DEV_URL'
/** Where the frame's build goes, under the built renderer (so the kit host serves both). */
export const FRAME_DIR = 'frame'

/**
 * What the frame's page loads from the built renderer: the window's own stylesheet (a page keeps the classes it got
 * from Renshi's sheet: `window` is the window's build manifest), then the frame's entry and the CSS it imports (`frame`,
 * the frame's own build manifest, its files under `FRAME_DIR`).
 */
export function frameAssets(window: Record<string, ManifestChunk>, frame: Record<string, ManifestChunk>): FrameAssets {
  const named = (manifest: Record<string, ManifestChunk>, suffix: string) =>
    Object.entries(manifest).find(([key, chunk]) => chunk.isEntry && (chunk.src ?? key).endsWith(suffix))
  const entry = named(frame, FRAME_ENTRY.slice('src/'.length))
  if (!entry) throw new Error("The renderer build has no frame entry: run 'pnpm build'.")
  const styles: string[] = []
  const cssOf = (manifest: Record<string, ManifestChunk>, base: string) => {
    const seen = new Set<string>()
    const walk = (key: string) => {
      if (seen.has(key)) return
      seen.add(key)
      const chunk = manifest[key]
      if (!chunk) return
      for (const imported of chunk.imports ?? []) walk(imported)
      for (const css of chunk.css ?? []) if (!styles.includes(`${base}${css}`)) styles.push(`${base}${css}`)
    }
    return walk
  }
  const windowEntry = named(window, 'index.html')
  if (windowEntry) cssOf(window, '/')(windowEntry[0])
  cssOf(frame, `/${FRAME_DIR}/`)(entry[0])
  return { scripts: [`/${FRAME_DIR}/${entry[1].file}`], styles }
}

const attr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/**
 * The frame's page: transparent (a matched color scheme keeps an iframe see-through), the kit's styles and scripts.
 * The app's own code comes after the parent connects (frame/main.ts). The same page is a spare frame booted ahead.
 */
export function framePage(assets: FrameAssets, theme: 'dark' | 'light'): string {
  // CORS-mode stylesheets: their rules stay readable in the frame (an app's CSS is pruned against Renshi's classes).
  const links = assets.styles.map((href) => `<link rel="stylesheet" crossorigin href="${attr(KIT_ORIGIN + href)}">`)
  const scripts = assets.scripts.map((src) => `<script type="module" src="${attr(KIT_ORIGIN + src)}"></script>`)
  return [
    '<!doctype html>',
    `<html${theme === 'dark' ? ' class="dark"' : ''} style="color-scheme: ${theme}; background: transparent">`,
    '<head>',
    '<meta charset="utf-8">',
    ...links,
    ...scripts,
    '</head>',
    '<body style="margin: 0; background: transparent"></body>',
    '</html>'
  ].join('\n')
}

// ---- serving -------------------------------------------------------------------------------------------------------

/** What serving needs from the app: the kit's files, the page's assets, which app a host is, its latest build. */
export interface FrameServerHost {
  /** A file of the kit (a path that never leaves its folder), or undefined. */
  kitFile(path: string, search: string): Promise<Response | undefined>
  assets(): FrameAssets | Promise<FrameAssets>
  /** The `appKey` a holder host was made for (`appFrameUrl`), or undefined. */
  holder(host: string): string | undefined
  build(key: string): Promise<{ bundle?: string; css?: string }>
  /** One of the app's own files (files/page-files.ts): `token` says which running frame asks, `path` is as the page named it. */
  file(key: string, token: string, path: string, request: Request): Promise<Response>
  /** `pnpm dev`: the kit comes from the frame's dev server (`safeKitPath`). */
  dev?: boolean
  /** That dev server's URL, its socket the only one a confined page opens. */
  devServer?: string
  /** A holder's page runs confined (`frameCsp`): a preview the user did not allow. */
  confined?(key: string): boolean
}

/** Where an app's page finds one of its files (`fileUrl`): the path is one encoded part, so no address rule changes it. */
const FILE_PATH = /^\/files\/([\w-]+)\/([^/]+)$/

const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })

/**
 * A kit path that stays in its folder: no `..`, no backslash, no NUL, no dot folder (the build's manifest). In
 * `pnpm dev` the dev server serves dot folders (its client in `node_modules/.pnpm`, raw imports such as the shadcn
 * skill's files), never a `.git` or `.env` (nor does Vite's `server.fs.deny`).
 */
function safeKitPath(path: string, dev = false): boolean {
  if (!path.startsWith('/') || /\\|\0/.test(path) || /(^|\/)\.\.?(\/|$)/.test(path)) return false
  return dev ? !/\/\.(git|env)(\/|\.|$)/.test(path) : !/(^|\/)\./.test(path)
}

export async function serveAppFrame(request: Request, host: FrameServerHost): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 })
  const url = new URL(request.url)
  const name = url.host.toLowerCase()
  const base = { 'x-content-type-options': 'nosniff' }
  if (name === KIT_HOST) {
    let path: string
    try {
      path = decodeURIComponent(url.pathname)
    } catch {
      return NOT_FOUND()
    }
    if (!safeKitPath(path, host.dev)) return NOT_FOUND()
    const file = await host.kitFile(path, url.search)
    if (!file) return NOT_FOUND()
    const origin = holderOrigin(request.headers.get('origin'))
    const headers = new Headers(file.headers)
    for (const [k, v] of Object.entries(base)) headers.set(k, v)
    headers.set('vary', 'Origin')
    if (origin) headers.set('access-control-allow-origin', origin)
    return new Response(file.body, { status: file.status, headers })
  }
  const key = HOLDER_HOST.test(name) ? host.holder(name) : undefined
  if (!key) return NOT_FOUND()
  const file = FILE_PATH.exec(url.pathname)
  if (file) {
    let path: string
    try {
      path = decodeURIComponent(file[2])
    } catch {
      return NOT_FOUND()
    }
    return host.file(key, file[1], path, request)
  }
  const page = { ...base, 'cache-control': 'no-store' }
  switch (url.pathname) {
    case '/':
    case '/frame.html': {
      const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'
      return new Response(framePage(await host.assets(), theme), {
        headers: { ...page, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': frameCsp(!!host.confined?.(key), host.devServer) }
      })
    }
    case '/app.js': {
      const { bundle } = await host.build(key)
      return bundle === undefined ? NOT_FOUND() : new Response(bundle, { headers: { ...page, 'content-type': 'text/javascript; charset=utf-8' } })
    }
    case '/app.css':
      return new Response((await host.build(key)).css ?? '', { headers: { ...page, 'content-type': 'text/css; charset=utf-8' } })
    default:
      return NOT_FOUND()
  }
}

import { createServer as netServer } from 'node:net'
import { resolve } from 'node:path'
import type { InlineConfig, Plugin, PluginOption, ViteDevServer } from 'vite'
import { FRAME_DEV_URL_ENV, FRAME_DIR, FRAME_ENTRY } from './frame-protocol'

/**
 * The code of an app's page in its own frame (features/apps/frame, docs/adr/0007) is a build of its own, never the
 * window's: the kit's Renshi components (MarkdownContent's links, use-settings) import modules that read `window.api`,
 * which a frame has none of. Its build swaps those modules for frame ones that ask over the port, before any kit
 * module loads (they read `window.api` as they load). Built with the window's renderer (electron.vite.config.ts,
 * `appFrameKit`), into `out/renderer/frame`; in `pnpm dev` a dev server of its own, which main's kit host proxies to
 * (`RENSHI_FRAME_DEV_URL`).
 */

/** Each window module the frame swaps out (by its real path) and its frame stand-in, from the repository's root. */
export const FRAME_SUBSTITUTES: Readonly<Record<string, string>> = {
  'src/renderer/src/lib/clients.ts': 'src/features/apps/frame/kit/clients.ts',
  'src/features/links/renderer/client.ts': 'src/features/apps/frame/kit/links-client.ts',
  'src/features/links/renderer/use-favicon.ts': 'src/features/apps/frame/kit/use-favicon.ts',
  // renshi:// links in MarkdownContent: chips whose look and press are Renshi's (frame/kit/link-states.ts).
  'src/renderer/src/settings/SettingsLinkChip.tsx': 'src/features/apps/frame/kit/SettingsLinkChip.tsx',
  'src/renderer/src/lib/artifact-reveal.ts': 'src/features/apps/frame/kit/artifact-reveal.tsx'
}

/**
 * A module id as Vite gives it: no query or hash, forward slashes. On Windows Vite's ids are `C:/…` while `resolve`
 * gives `C:\…`: compared as they come, no module was swapped and the frame read `window.api` (undefined there).
 */
export const moduleKey = (id: string) => id.replace(/[?#].*$/, '').replace(/\\/g, '/')

/** Resolves every import as Vite would, then swaps the modules `FRAME_SUBSTITUTES` names. */
export function substitutes(root: string): Plugin {
  const swap = new Map(Object.entries(FRAME_SUBSTITUTES).map(([from, to]) => [moduleKey(resolve(root, from)), moduleKey(resolve(root, to))]))
  return {
    name: 'renshi:frame-substitutes',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      const to = resolved && swap.get(moduleKey(resolved.id))
      return to ?? resolved
    }
  }
}

export interface FrameBuildOptions {
  /** The repository's root. */
  root: string
  command: 'build' | 'serve'
  /** `serve`: the dev server's port, its HMR socket's too (the page's origin, the kit host, has none). */
  port?: number
  /** The window renderer's target (electron-vite's Chrome version). */
  target?: string | string[] | false
  /** Where the build goes (default `out/renderer/frame`); `write: false` keeps it in memory (the bundle test). */
  outDir?: string
  write?: boolean
}

/** Vite's config for the frame's code. */
export async function frameViteConfig({ root, command, port, target, outDir, write = true }: FrameBuildOptions): Promise<InlineConfig> {
  const { default: react } = await import('@vitejs/plugin-react')
  const plugins: PluginOption[] = [substitutes(root), react()]
  // In `pnpm dev` the frame imports Renshi's stylesheet itself; a build links the window's (main's frame page).
  if (command === 'serve') plugins.push((await import('@tailwindcss/vite')).default())
  return {
    configFile: false,
    root,
    // Its own: two dev servers must not share an optimizer cache, and the kit host refuses dot folders (`.vite`).
    cacheDir: resolve(root, 'node_modules/renshi-frame-vite'),
    base: command === 'build' ? './' : '/',
    mode: command === 'build' ? 'production' : 'development',
    logLevel: 'warn',
    plugins,
    resolve: {
      // One React for the kit and the app it runs.
      dedupe: ['react', 'react-dom'],
      alias: { '@': resolve(root, 'src/renderer/src') }
    },
    // Vite's client in the frame (CSS and React Refresh import it) connects straight to this server's socket.
    server: { port, strictPort: true, ws: { host: 'localhost', clientPort: port } },
    build: {
      outDir: outDir ?? resolve(root, 'out/renderer', FRAME_DIR),
      emptyOutDir: true,
      write,
      manifest: true,
      minify: false,
      reportCompressedSize: false,
      modulePreload: { polyfill: false },
      ...(target !== undefined && { target }),
      rolldownOptions: { input: { frame: resolve(root, FRAME_ENTRY) } }
    }
  }
}

/**
 * The renderer's plugin (electron.vite.config.ts): builds the frame after the window, or starts its dev server with
 * the window's and tells main where it is.
 */
export function appFrameKit(root: string): Plugin {
  let target: string | string[] | false | undefined
  let server: ViteDevServer | undefined
  return {
    name: 'renshi:app-frame-kit',
    configResolved(config) {
      target = config.build.target
    },
    async closeBundle() {
      if (server) return
      const { build } = await import('vite')
      await build(await frameViteConfig({ root, command: 'build', target }))
    },
    async configureServer(window) {
      const { createServer } = await import('vite')
      server = await createServer(await frameViteConfig({ root, command: 'serve', port: await freePort() }))
      await server.listen()
      const url = server.resolvedUrls?.local[0]
      if (url) process.env[FRAME_DEV_URL_ENV] = url
      window.httpServer?.once('close', () => void server?.close())
    }
  }
}

/** A port free now on localhost, for the frame's dev server. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = netServer()
    probe.once('error', reject)
    probe.listen(0, 'localhost', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })
}

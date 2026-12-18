import { join } from 'node:path'

/**
 * The preloads Renshi adds to extensions' service workers and pages on an identity's partition, built beside the
 * window's (electron.vite.config.ts, sources in src/preload/extensions/): `namespace` (task A's workaround for
 * Chromium's own `browser` namespace) and `walls` (task C's `messages` wall). Each registered once per partition
 * (`session.registerPreloadScript`, types `service-worker` and `frame`), after electron-chrome-extensions' own.
 */
export const EXTENSION_PRELOADS = {
  namespace: 'extension-namespace.cjs',
  walls: 'extension-walls.cjs'
} as const

/** A built preload's absolute path (main's bundle is `out/main/index.js`, the preloads `out/preload/`). */
export const extensionPreload = (name: keyof typeof EXTENSION_PRELOADS): string => join(import.meta.dirname, '../preload', EXTENSION_PRELOADS[name])

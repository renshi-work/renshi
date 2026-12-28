import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { bundleServerHost, HOST_BUNDLE, SCHEMA_BUNDLE } from './src/features/apps/main/server/host-bundle'
import { appFrameKit } from './src/features/apps/main/frame-bundle'
import { bundleDictationHost, DICTATION_HOST } from './src/features/dictation/main/engines/local/host-bundle'
import { devWindowHtml } from './src/main/shell/window-csp'

/**
 * An app's server host (`src/features/apps/main/server/host-entry.ts`), the entry its child processes run, and the
 * schema child (`schema-entry.ts`): each one self-contained file next to main's index.js, unpacked from the asar
 * (electron-builder.yml) so the child's `--allow-fs-read` can name it. Not a `?modulePath` chunk: those share main's
 * external node_modules and ESM output.
 */
function appServerHost(): Plugin {
  const entries = { [HOST_BUNDLE]: 'host-entry.ts', [SCHEMA_BUNDLE]: 'schema-entry.ts' }
  return {
    name: 'renshi:app-server-host',
    apply: 'build',
    async generateBundle() {
      for (const [fileName, entry] of Object.entries(entries)) {
        const { code, files } = await bundleServerHost(resolve(__dirname, 'src/features/apps/main/server', entry))
        for (const file of files) this.addWatchFile(file)
        this.emitFile({ type: 'asset', fileName, source: code })
      }
    }
  }
}

/**
 * The dictation host (`src/features/dictation/main/engines/local/host-entry.ts`): the utility process that runs
 * transcribe-cpp, one self-contained file next to main's index.js, unpacked from the asar (electron-builder.yml) with
 * transcribe-cpp and koffi so their native libraries load from real files.
 */
function dictationHost(): Plugin {
  return {
    name: 'renshi:dictation-host',
    apply: 'build',
    async generateBundle() {
      const { code, files } = await bundleDictationHost(resolve(__dirname, 'src/features/dictation/main/engines/local/host-entry.ts'))
      for (const file of files) this.addWatchFile(file)
      this.emitFile({ type: 'asset', fileName: DICTATION_HOST, source: code })
    }
  }
}

/** The window's CSP keeps inline script out (src/main/shell/window-csp.ts); the dev server's page lets React Refresh's in. */
function devWindowCsp(): Plugin {
  return { name: 'renshi:dev-window-csp', apply: 'serve', transformIndexHtml: { order: 'pre', handler: devWindowHtml } }
}

export default defineConfig({
  main: { plugins: [appServerHost(), dictationHost()] },
  preload: {
    build: {
      // A sandboxed preload can only require `electron`: Sentry's preload is bundled in, and so would be `diff` (behind
      // features/project-files' shared index, which the contracts import) if the preload used it: it is dropped instead.
      externalizeDeps: { exclude: ['@sentry/electron', 'diff'] },
      // Sandboxed preload scripts must be CommonJS. Besides the window's, the preloads of the identities' Chrome
      // extensions (features/browsers/main/extensions/preloads.ts): each self-contained, requiring `electron` alone.
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          'extension-namespace': resolve(__dirname, 'src/preload/extensions/browser-namespace.ts'),
          'extension-walls': resolve(__dirname, 'src/preload/extensions/walls.ts')
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    // appFrameKit: the code of an app's page in its own frame, a build of its own (frame-bundle.ts says why).
    plugins: [react(), tailwindcss(), appFrameKit(__dirname), devWindowCsp()],
    build: {
      // Main's frame page links the window's stylesheet, found in the manifest (src/features/apps/main/frame-protocol.ts).
      manifest: true
    },
    resolve: {
      // One React for Renshi and the apps it runs (the packages list react as a peer).
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': resolve(__dirname, 'src/renderer/src')
      }
    }
  }
})

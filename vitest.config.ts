import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// One time zone everywhere, so snapshots that print a date read the same on a laptop and in CI. Set here, in the main
// process, so every worker gets it (Node applies TZ only when the main thread sets it).
process.env.TZ = 'UTC'

// Unit tests sit next to the code they test (`*.test.ts`) and run in Node: Electron stays behind each module's host
// interface, so no test starts it. Renderer modules resolve `@` as in electron.vite.config.ts.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('src/renderer/src', import.meta.url)) } },
  test: {
    environment: 'node',
    // Vitest swaps CSS for an empty string unless told otherwise: the apps' compiler reads Renshi's theme as text.
    css: { include: [/theme\.css/] },
    include: ['src/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'resources/apps/**/*.test.ts']
  }
})

import { builtinModules } from 'node:module'
import { rolldown } from 'rolldown'

/** Where electron.vite.config.ts writes the server host, next to main's `index.js`. */
export const HOST_BUNDLE = 'app-server-host.cjs'
/** And the schema child (`schema-entry.ts`, Drizzle Kit in it). */
export const SCHEMA_BUNDLE = 'app-schema-host.cjs'

const NODE = new Set(builtinModules)

/**
 * `host-entry.ts` or `schema-entry.ts` as one CommonJS file with everything but Node's builtins in it (Drizzle, Drizzle
 * Kit included): a confined child reads no other file of Renshi, and an unpacked file cannot resolve the asar's
 * node_modules. Used by the main build (electron.vite.config.ts) and by the process tests.
 */
export async function bundleServerHost(entry: string): Promise<{ code: string; files: string[] }> {
  const build = await rolldown({
    input: entry,
    platform: 'node',
    external: (id) => id.startsWith('node:') || NODE.has(id),
    logLevel: 'warn',
    onLog: (level, log, handler) => {
      // The database drivers Drizzle and Drizzle Kit name (pg, mysql2…), for drivers and commands Renshi never runs: left out.
      if (log.code === 'UNRESOLVED_IMPORT' && /node_modules[\\/]drizzle-(kit|orm)[\\/]/.test(log.id ?? '')) return
      handler(level, log)
    }
  })
  try {
    const { output } = await build.generate({ format: 'cjs', codeSplitting: false })
    const [main] = output
    if (main.type !== 'chunk') throw new Error(`${entry}: no code bundled.`)
    return { code: main.code, files: main.moduleIds.filter((id) => !id.startsWith('\0')) }
  } finally {
    await build.close()
  }
}

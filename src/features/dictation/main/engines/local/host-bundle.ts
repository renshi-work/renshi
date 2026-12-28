import { builtinModules } from 'node:module'
import { rolldown } from 'rolldown'

export { DICTATION_HOST } from './protocol'

const NODE = new Set(builtinModules)

/**
 * `host-entry.ts` as one CommonJS file, transcribe-cpp left out: it is imported from node_modules at run time (ESM, a
 * dynamic `import()`), where its loader finds the native package of the platform. Self-contained otherwise, so the
 * unpacked file needs nothing of app.asar.
 */
export async function bundleDictationHost(entry: string): Promise<{ code: string; files: string[] }> {
  const build = await rolldown({
    input: entry,
    platform: 'node',
    external: (id) => id === 'transcribe-cpp' || id === 'electron' || id.startsWith('node:') || NODE.has(id),
    logLevel: 'warn'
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

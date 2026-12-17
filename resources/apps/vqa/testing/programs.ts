import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Host } from './host'

/**
 * The programs Testing has Playwright run, kept as files of the app (`programs/`), never inside the server's code: they
 * run in the project's Playwright, not in the app's process, which starts no command itself. Copied into the data folder
 * when they differ: the trace reader unpacks traces beside itself, never in the project.
 */
export function programPath({ dir, dataDir }: Pick<Host, 'dir' | 'dataDir'>, name: 'reporter.cjs' | 'trace-reader.cjs'): string {
  const from = join(dir, 'programs', name)
  const to = join(dataDir, name)
  const same = existsSync(to) && readFileSync(to).equals(readFileSync(from))
  if (!same) {
    mkdirSync(dataDir, { recursive: true })
    copyFileSync(from, to)
  }
  return to
}

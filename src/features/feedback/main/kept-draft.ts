import { readFile, rm, writeFile } from 'node:fs/promises'
import { deserialize, serialize } from 'node:v8'
import type { KeptDraft } from '../shared'

/** How long a kept draft waits for Renshi to reopen; older, it is dropped (the user went on without restarting). */
export const KEEP_MS = 30 * 60_000

/**
 * The draft kept across a restart, in one file of the data folder (`v8` keeps the screenshots' bytes as they are).
 * `take` gives it at most once: the file goes whatever it holds.
 */
export function keptDrafts(file: string, now: () => number = Date.now) {
  return {
    async keep(draft: KeptDraft): Promise<void> {
      await writeFile(file, serialize({ at: now(), draft }))
    },
    async take(): Promise<KeptDraft | null> {
      try {
        const kept = deserialize(await readFile(file)) as { at: number; draft: KeptDraft }
        return now() - kept.at <= KEEP_MS ? kept.draft : null
      } catch {
        return null
      } finally {
        await rm(file, { force: true })
      }
    }
  }
}

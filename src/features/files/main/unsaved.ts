import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord, readJson, writeJsonAtomic } from '../../../main/platform'
import type { UnsavedEdits } from '../shared'

const isEdits = (value: unknown): value is UnsavedEdits =>
  isRecord(value) && typeof value.path === 'string' && typeof value.text === 'string' && isRecord(value.base) && typeof value.base.text === 'string' && typeof value.base.version === 'string'

/**
 * Copies of the text the user typed in a tab's files (Files, Artifacts) and that is not saved yet, one file each in the app's own data folder (never in
 * the project): the window gives them a moment after each edit, so a reload, a crash, a killed app or a computer that
 * stops loses at most that moment. Taken away once the file is saved or its edits dropped, and with the session.
 */
export class UnsavedFiles {
  constructor(private dir: string) {}

  private file(path: string) {
    return join(this.dir, `${createHash('sha256').update(path).digest('hex').slice(0, 24)}.json`)
  }

  /** In one go, so two calls for one file are kept in their order. */
  keep(path: string, edits: Omit<UnsavedEdits, 'path'> | null) {
    if (!edits) return rmSync(this.file(path), { force: true })
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    writeJsonAtomic(this.file(path), { path, text: edits.text, base: edits.base } satisfies UnsavedEdits, { mode: 0o600 })
  }

  list(): UnsavedEdits[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir)
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => readJson<UnsavedEdits | null>(join(this.dir, name), { fallback: null, guard: isEdits }) ?? [])
  }

  any(): boolean {
    return existsSync(this.dir) && readdirSync(this.dir).some((name) => name.endsWith('.json'))
  }
}

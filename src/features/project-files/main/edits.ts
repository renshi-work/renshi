import { randomBytes } from 'node:crypto'
import { link, mkdir, open, rename, rm } from 'node:fs/promises'
import { existsSync, lstatSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { isInside, isLocked, isWindows, realTarget } from '../../../main/platform'
import { MAX_FILE, insideFolder } from '../../files/main'
import type { ProjectFile, ProjectFileWriteResult, ReadOnlyReason } from '../shared'
import { lineEnding, withEndingsOf } from '../../files/shared'
import { encode, inTurn, isProtected, projectFile, readDisk, readOnlyReason, stampNow, versionOf, type DiskFile } from './disk'

const REFUSED: Record<ReadOnlyReason, string> = {
  encoding: 'This file is not UTF-8 text: saving it here would damage it.',
  protected: 'This file belongs to git or to Renshi and is not edited here.',
  permission: 'This file is read-only: its permissions do not allow writing.'
}
const TOO_LARGE = 'Files over 1 MB are not edited here.'

/** Files whose shape and last save are remembered, the most recent ones. */
const REMEMBERED = 500
/** Looks and renames tried in a row before a save gives up (Windows refuses to replace a file another program holds open). */
const TRIES = 6

/** What a save needs to know of a file beyond what is on disk. */
interface Remembered {
  /** Its shape when last read or saved, so "Save again" after a deletion makes the same file. */
  mode?: number
  bom?: boolean
  ending?: string
  /** This session's last save: what it made, and every version it was built on (null: the file was missing). */
  saved?: { version: string; from: Set<string | null> }
}

/**
 * Reading a session's project files for the editor and saving the user's edits (`ProjectFilesCalls.readText` / `write`).
 * A save never leaves half a file: the text goes to a temporary file beside it, flushed, then renamed over it, once the
 * file was seen unchanged just before. Reads and saves of one file take turns (`inTurn`), across sessions too.
 */
export class ProjectFileEdits {
  private remembered = new Map<string, Remembered>()
  /** Where each file really was when the window was last shown it: a link put in its place since is not followed out of the folder. */
  private shownAt = new Map<string, string>()
  private disposed = false

  constructor(
    private cwd: () => string,
    /** A save is on disk (called before any other read of that file): `real` is where the file really is. */
    private saved: (real: string, version: string) => void
  ) {}

  /** After it, a save still waiting for its turn writes nothing: the session's folder may be on its way out. */
  dispose() {
    this.disposed = true
  }

  async readText(path: string): Promise<ProjectFile> {
    const { folder, asked, real, inside } = this.locate(path)
    return inTurn(real, async () => {
      const disk = await readDisk(real)
      this.saw(real, disk.version)
      this.remember(real, disk)
      this.shown(asked, real, disk, inside)
      return projectFile(folder, asked, real, disk)
    })
  }

  async write(path: string, text: string, base: string | null): Promise<ProjectFileWriteResult> {
    const { folder, asked, real, inside } = this.locate(path)
    if (isProtected(folder, asked, real)) throw new Error(REFUSED.protected)
    // Half a character (a lone surrogate) has no UTF-8 form: it would be saved as something else.
    if (/\p{Surrogate}/u.test(text)) throw new Error('The text holds a broken character that cannot be saved.')
    // Writing a file again makes its folders, never the session's own: a separate copy that was removed stays so.
    if (!existsSync(folder)) throw new Error('The folder this session works in is no longer there.')
    return inTurn(real, async () => {
      if (realTarget(asked) !== real) throw new Error('This file moved as it was being saved: try again.')
      const disk = await readDisk(real)
      this.saw(real, disk.version)
      if (this.disposed) throw new Error('This session is closed.')
      const conflict = async (now: DiskFile): Promise<ProjectFileWriteResult> => {
        this.shown(asked, real, now, inside)
        return { ok: false, disk: await projectFile(folder, asked, real, now) }
      }
      if (!this.follows(real, base, disk.version)) {
        // Someone else saved the very same text: nothing is lost either way.
        const same = disk.kind === 'text' && disk.utf8 && this.bytesFor(real, disk, text).equals(disk.bytes)
        return same ? { ok: true, version: disk.version } : conflict(disk)
      }
      // The window showed another file: the same text, or none, is no leave to write outside the folder.
      if (!inside && this.shownAt.get(asked) !== real) {
        throw new Error(`This file is now a link out of the project${disk.kind === 'missing' ? ', to a file that is not there.' : '. Open it again to see where it leads, then save.'}`)
      }
      if (disk.kind === 'too-large') throw new Error(TOO_LARGE)
      if (disk.kind === 'binary') throw new Error('This file is not text.')
      const reason = disk.kind === 'text' && (await readOnlyReason(folder, asked, real, disk.utf8))
      if (reason) throw new Error(REFUSED[reason])

      const bytes = this.bytesFor(real, disk, text)
      if (bytes.length > MAX_FILE) throw new Error(TOO_LARGE)
      const version = versionOf(bytes)
      if (version !== disk.version) {
        const moved = disk.kind === 'text' ? await replace(real, bytes, disk) : await create(real, bytes, inside, this.remembered.get(real)?.mode)
        if (moved) return conflict(moved)
      }
      this.remember(real, disk)
      const known = this.remembered.get(real)!
      const from = known.saved?.from ?? new Set<string | null>()
      known.saved = { version, from: from.add(base).add(disk.version) }
      known.ending = lineEnding(bytes.toString('utf8')) ?? known.ending
      this.saved(real, version)
      return { ok: true, version }
    })
  }

  /**
   * Whether what is on disk is what a save or a watch built on `base` expects: `base` itself, or what this session's own
   * last save made of it (the window asked again before it heard of that save).
   */
  follows(real: string, base: string | null, version: string | null): boolean {
    if (base === version) return true
    const saved = this.remembered.get(real)?.saved
    return !!saved && saved.version === version && saved.from.has(base)
  }

  /** The file was found at `version`: once that is not this session's last save any more, nothing follows from that save. */
  saw(real: string, version: string | null) {
    const known = this.remembered.get(real)
    if (known?.saved && known.saved.version !== version) delete known.saved
  }

  private locate(path: string) {
    const folder = this.cwd()
    const asked = insideFolder(folder, path)
    const real = realTarget(asked)
    if (!real) throw new Error('That link leads nowhere.')
    return { folder, asked, real, inside: isInside(realTarget(folder) ?? folder, real) }
  }

  /** The window is given the file as it is at `real`. A link to nothing says nothing of where it leads: that does not count. */
  private shown(asked: string, real: string, disk: DiskFile, inside: boolean) {
    if (disk.kind === 'missing' && !inside) return
    this.shownAt.delete(asked)
    this.shownAt.set(asked, real)
    if (this.shownAt.size > REMEMBERED) this.shownAt.delete(this.shownAt.keys().next().value!)
  }

  private bytesFor(real: string, disk: DiskFile, text: string): Buffer {
    const known = this.remembered.get(real)
    const [before, bom] = disk.kind === 'text' ? [disk.text, disk.bom] : ['', known?.bom ?? false]
    return encode(withEndingsOf(before, text, known?.ending), bom)
  }

  private remember(real: string, disk: DiskFile) {
    const known = this.remembered.get(real) ?? {}
    if (disk.kind === 'text') {
      known.mode = Number(disk.stat.mode) & 0o7777
      known.bom = disk.bom
      known.ending = lineEnding(disk.text) ?? known.ending
    }
    this.remembered.delete(real)
    this.remembered.set(real, known)
    for (const oldest of this.remembered.keys()) {
      if (this.remembered.size <= REMEMBERED) break
      this.remembered.delete(oldest)
    }
  }
}

/** A file beside `real` holding `bytes`, flushed to disk, with the mode and owner asked for. */
async function writeBeside(real: string, bytes: Buffer, mode?: number, owner?: { uid: number; gid: number }): Promise<string> {
  const temp = join(dirname(real), `.renshi-${randomBytes(6).toString('hex')}.tmp`)
  const handle = await open(temp, 'wx', mode ?? 0o666).catch((error: unknown) => {
    throw isLocked(error) ? new Error("This file's folder does not allow writing.", { cause: error }) : error
  })
  try {
    await handle.writeFile(bytes)
    if (!isWindows) {
      const made = await handle.stat()
      // Kept where the user may give files away (their own groups); else the file becomes theirs, as with any editor that renames.
      if (owner && (made.uid !== owner.uid || made.gid !== owner.gid)) await handle.chown(owner.uid, owner.gid).catch(() => {})
      if (mode !== undefined) await handle.chmod(mode)
    }
    await handle.sync()
  } catch (error) {
    await handle.close()
    await rm(temp, { force: true })
    throw error
  }
  await handle.close()
  return temp
}

/** Puts `bytes` in place of the file read as `disk`. When its contents changed since, nothing is written: what is there now. */
async function replace(real: string, bytes: Buffer, disk: Extract<DiskFile, { kind: 'text' }>): Promise<DiskFile | undefined> {
  const { mode, uid, gid } = disk.stat
  const temp = await writeBeside(real, bytes, Number(mode) & 0o7777, { uid: Number(uid), gid: Number(gid) })
  try {
    let { stamp }: { stamp: string | null } = disk
    for (let attempt = 1; ; attempt++) {
      if (stampNow(real) !== stamp) {
        const now = await readDisk(real)
        if (now.version !== disk.version) return now
        stamp = now.stamp
        if (attempt >= TRIES) throw new Error('This file keeps changing: try again in a moment.')
        continue
      }
      try {
        // Right after the look above, with nothing in between: no other program's write can be lost but in this instant.
        renameSync(temp, real)
        return undefined
      } catch (error) {
        if (!isWindows || !isLocked(error)) throw error
        if (attempt >= TRIES) throw new Error('Another program is using this file: try again in a moment.', { cause: error })
      }
      await wait(25 * 2 ** attempt)
    }
  } finally {
    await rm(temp, { force: true })
  }
}

/** Makes the file, and its folder (`inside` the session's only), if it is still missing; else what is there now. */
async function create(real: string, bytes: Buffer, inside: boolean, mode?: number): Promise<DiskFile | undefined> {
  if (inside) await mkdir(dirname(real), { recursive: true })
  else if (!existsSync(dirname(real))) throw new Error('The folder this link leads to is no longer there.')
  const temp = await writeBeside(real, bytes, mode)
  try {
    // Unlike a rename, a hard link never takes the place of a file that came meanwhile.
    await link(temp, real)
    return undefined
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' || lstatSync(real, { throwIfNoEntry: false })) return await readDisk(real)
    // A disk without hard links (exFAT, some network drives).
    await rename(temp, real)
    return undefined
  } finally {
    await rm(temp, { force: true })
  }
}

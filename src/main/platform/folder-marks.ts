import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ChangedFile } from '@renshi/app-sdk/server'
import { git, runTool } from './git'

/** An untracked file larger than this is left out: copying it at every mark would take too long. */
const MAX_UNTRACKED = 50 * 1024 * 1024

const TIMEOUT = 120_000

/**
 * Marks of a folder in a Git repository as it is now (tracked, uncommitted and untracked files; ignored ones never count), and what
 * changed since one. A mark is the id of a Git tree. The user's repository is only read (git may renew
 * the date of an object it meets there): the index is a copy, and the
 * new files' contents go to `dir`, a store of Git objects of our own that borrows the repository's.
 */
export class FolderMarks {
  private closed = false

  constructor(private host: { cwd(): string; /** Outside the folder; made at the first mark. Marks go with it. */ dir: string }) {}

  /** The folder as it is now. Rejects outside a Git repository. */
  async mark(): Promise<string> {
    const cwd = this.host.cwd()
    const { dir } = this.host
    const [index, objects] = (await git(cwd, ['rev-parse', '--path-format=absolute', '--git-path', 'index', '--git-path', 'objects'])).split(/\r?\n/).map((p) => resolve(p))
    if (this.closed) throw new Error('The session is closed.')
    mkdirSync(join(dir, 'info'), { recursive: true })
    writeFileSync(join(dir, 'info', 'alternates'), `${objects}\n`)
    const copy = join(dir, `index-${randomUUID()}`)
    const run = (args: string[], input?: string) =>
      runTool('git', [...QUIET, '-c', `core.hooksPath=${join(dir, 'no-hooks')}`, '-C', cwd, ...args], undefined, { input, timeout: TIMEOUT, env: { GIT_INDEX_FILE: copy, GIT_OBJECT_DIRECTORY: dir } })
    try {
      // With the user's index git only reads the files that changed since. None yet: a repository without a first commit or file.
      const modified = statSync(index, { throwIfNoEntry: false })?.mtimeMs
      if (modified !== undefined) {
        copyFileSync(index, copy)
        // Its age, rounded down: git reads again the files as young as their index, which may have changed in that same instant.
        utimesSync(copy, Math.floor(modified / 1000), Math.floor(modified / 1000))
      }
      const [untracked] = await Promise.all([
        // From the user's own index, at the same time as the other command writes the copy.
        runTool('git', ['-C', cwd, 'ls-files', '-z', '--others', '--exclude-standard'], undefined, { timeout: TIMEOUT }),
        modified === undefined ? undefined : run(['add', '--update', '--', '.'])
      ])
      // (`--remove`: one may be gone since.) A repository inside this one is listed as "name/": not ours to read.
      const added = untracked.split('\0').filter((path) => path && !path.endsWith('/') && small(join(cwd, path)))
      if (added.length) await run(['update-index', '--add', '--remove', '-z', '--stdin'], `${added.join('\0')}\0`)
      return (await run(['write-tree'])).trim()
    } finally {
      rmSync(copy, { force: true })
      rmSync(`${copy}.lock`, { force: true })
    }
  }

  /** The session is going: its marks' folder is not made again. */
  dispose() {
    this.closed = true
  }

  /** The files that differ from `mark`, by path; undefined when the mark is gone (or never was). */
  async changedSince(mark: string): Promise<ChangedFile[] | undefined> {
    if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(mark)) return undefined
    const now = await this.mark()
    const run = (args: string[]) => runTool('git', ['-C', this.host.cwd(), ...args], undefined, { timeout: TIMEOUT, env: { GIT_OBJECT_DIRECTORY: this.host.dir } })
    try {
      // Equal marks still say whether the tree is there.
      await run(['cat-file', '-e', `${mark}^{tree}`])
      return mark === now ? [] : changedFiles(await run(['diff-tree', '-r', '-z', '-M', '--relative', '--raw', '--numstat', mark, now, '--']))
    } catch {
      return undefined
    }
  }
}

/** The user's settings that would warn, refuse a file or write in their repository; contents are kept for a short time, so barely compressed. */
const QUIET = ['-c', 'core.safecrlf=false', '-c', 'core.splitIndex=false', '-c', 'core.looseCompression=1']

function small(path: string): boolean {
  const info = statSync(path, { throwIfNoEntry: false })
  // A link to nowhere is a file of its own for git.
  return !info || info.size <= MAX_UNTRACKED
}

const STATUS: Record<string, ChangedFile['status']> = { A: 'added', C: 'added', D: 'deleted', R: 'renamed' }

/** Reads `git diff-tree -r -z -M --raw --numstat`: first every file's line, then every file's counts ("-" for a binary one). */
export function changedFiles(out: string): ChangedFile[] {
  const fields = out.split('\0')
  const files = new Map<string, ChangedFile>()
  for (let i = 0; i < fields.length; i++) {
    const raw = /^:\d+ \d+ \S+ \S+ ([A-Z])\d*$/.exec(fields[i])
    if (raw) {
      // A rename: the old path, then the new one.
      if (raw[1] === 'R' || raw[1] === 'C') i++
      const path = fields[++i]
      files.set(path, { path, status: STATUS[raw[1]] ?? 'modified' })
      continue
    }
    const counts = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(fields[i])
    if (!counts) continue
    const file = files.get(counts[3] || fields[(i += 2)])
    if (file && counts[1] !== '-') Object.assign(file, { added: Number(counts[1]), removed: Number(counts[2]) })
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path))
}

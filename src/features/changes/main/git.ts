import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runTool } from '../../../main/platform/git'
import type { GitFile, GitFileStatus, GitStatus } from '../shared'

/**
 * Read and act on a session's working folder with git: its status and diffs, commit and push. Everything runs in the
 * session's cwd (its worktree, or the project folder).
 */

const git = (cwd: string, args: string[], opts?: { ok?: number[]; input?: string; timeout?: number }) => runTool('git', args, cwd, opts)

// ---- Status --------------------------------------------------------------------

function fileStatus(xy: string): GitFileStatus {
  if (xy.includes('A')) return 'added'
  if (xy.includes('D')) return 'deleted'
  return 'modified'
}

/** Parses `git status --porcelain=v2 --branch -z`. */
export function parseStatus(out: string): Omit<GitStatus, 'base' | 'unpushed'> {
  const fields = out.split('\0')
  const status: Omit<GitStatus, 'base' | 'unpushed'> = { branch: null, ahead: 0, behind: 0, files: [] }
  for (let i = 0; i < fields.length; i++) {
    const line = fields[i]
    if (!line) continue
    if (line.startsWith('# branch.oid ')) {
      const oid = line.slice('# branch.oid '.length)
      if (/^[0-9a-f]+$/.test(oid)) status.head = oid.slice(0, 7)
    } else if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length)
      status.branch = head === '(detached)' ? null : head
    } else if (line.startsWith('# branch.upstream ')) {
      status.upstream = line.slice('# branch.upstream '.length)
    } else if (line.startsWith('# branch.ab ')) {
      const [ahead, behind] = line.slice('# branch.ab '.length).split(' ')
      status.ahead = Math.abs(Number(ahead))
      status.behind = Math.abs(Number(behind))
    } else if (line.startsWith('1 ')) {
      const parts = line.split(' ')
      status.files.push({ path: parts.slice(8).join(' '), status: fileStatus(parts[1]), staged: parts[1][0] !== '.' })
    } else if (line.startsWith('2 ')) {
      const parts = line.split(' ')
      // The original path is the next NUL-separated field.
      status.files.push({ path: parts.slice(9).join(' '), oldPath: fields[++i], status: 'renamed', staged: parts[1][0] !== '.' })
    } else if (line.startsWith('u ')) {
      status.files.push({ path: line.split(' ').slice(10).join(' '), status: 'conflicted', staged: false })
    } else if (line.startsWith('? ')) {
      status.files.push({ path: line.slice(2), status: 'untracked', staged: false })
    }
  }
  return status
}

/** Added/removed line counts per path from `git diff --numstat -z`. */
export function parseNumstat(out: string): Map<string, { additions: number; deletions: number }> {
  const counts = new Map<string, { additions: number; deletions: number }>()
  const fields = out.split('\0')
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]
    if (!field) continue
    const [add, del, path] = field.split('\t')
    // Renames leave the path empty and put "old\0new" in the next two fields.
    const target = path || ((i += 2), fields[i])
    // Binary files report "-".
    counts.set(target, { additions: Number(add) || 0, deletions: Number(del) || 0 })
  }
  return counts
}

/** The working folder's branch, its sync state and every uncommitted file. Null outside git. */
export async function gitStatus(cwd: string, base?: string): Promise<GitStatus | null> {
  let out: string
  try {
    out = await git(cwd, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'])
  } catch {
    return null
  }
  const status = parseStatus(out)
  const numstat = await git(cwd, ['diff', 'HEAD', '--numstat', '-z', '-M']).catch(() => '')
  const counts = parseNumstat(numstat)
  const files: GitFile[] = status.files.map((f) => ({ ...f, ...counts.get(f.path) }))
  files.sort((a, b) => a.path.localeCompare(b.path))

  // Without an upstream (a fresh worktree branch), or with one deleted since (git names it but cannot count), what is
  // not pushed is everything committed since the branch left its base.
  let unpushed = status.ahead
  if (base && !out.includes('\0# branch.ab ')) {
    unpushed = Number(await git(cwd, ['rev-list', '--count', `${base}..HEAD`]).catch(() => '0')) || 0
  }
  return { ...status, files, base, unpushed }
}

/** Unified diff of one file against HEAD (untracked files diff against nothing). */
export async function fileDiff(cwd: string, file: GitFile): Promise<string> {
  if (file.status === 'untracked') {
    // --no-index exits 1 when the files differ, which they always do here.
    return git(cwd, ['diff', '--no-index', '--', '/dev/null', file.path], { ok: [1] })
  }
  const paths = file.oldPath ? [file.oldPath, file.path] : [file.path]
  try {
    return await git(cwd, ['diff', 'HEAD', '-M', '--', ...paths])
  } catch {
    // No commit yet: everything is staged against the empty tree.
    return git(cwd, ['diff', '--cached', '--', ...paths])
  }
}

// ---- Commit and push -------------------------------------------------------------

/** Commits exactly `paths` (new, changed and deleted files alike), leaving everything else as it is. */
export async function commit(cwd: string, message: string, paths: string[]): Promise<void> {
  if (!message.trim()) throw new Error('Write a commit message.')
  if (!paths.length) throw new Error('Select at least one file to commit.')
  // `git add` rejects a deleted path that is already out of the index; stage removals with rm instead.
  const present = paths.filter((p) => existsSync(join(cwd, p)))
  const gone = paths.filter((p) => !present.includes(p))
  if (present.length) await git(cwd, ['add', '-A', '--', ...present])
  if (gone.length) await git(cwd, ['rm', '-q', '--cached', '--ignore-unmatch', '--', ...gone])
  await git(cwd, ['commit', '-m', message.trim(), '--', ...paths], { timeout: 120_000 })
}

/**
 * Pushes the current branch, setting its upstream on the first push. A branch whose upstream has another name (a
 * placeholder branch pushed before the session's first message, renamed since) is pushed under its own name to that
 * upstream's remote, which becomes its upstream: a plain `push` refuses it.
 */
export async function push(cwd: string): Promise<void> {
  const branch = (await git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'], { ok: [1] })).trim()
  const config = (key: string) => (branch ? git(cwd, ['config', `branch.${branch}.${key}`], { ok: [1] }).then((v) => v.trim()) : Promise.resolve(''))
  const [remote, merge] = await Promise.all([config('remote'), config('merge')])
  const tracksItself = !!remote && remote !== '.' && merge === `refs/heads/${branch}`
  await git(cwd, tracksItself ? ['push'] : ['push', '-u', remote && remote !== '.' ? remote : 'origin', 'HEAD'], { timeout: 120_000 })
}

import { defaultBase, runTool } from '../../../main/platform/git'
import type { BranchChanges, BranchCommit, DiffRange, GitFile, GitFileStatus } from '../shared'
import { parseNumstat, parseStatus } from './git'

/**
 * What a session's branch changed beyond its uncommitted files: everything since the branch left its target, its
 * commits, one commit's files, and the branches it can be compared with.
 */

const git = (cwd: string, args: string[]) => runTool('git', args, cwd)

/** The commits listed, at most: the newest ones, the older left out. */
const MAX_COMMITS = 200

/** Files from `git diff --name-status -z` (or `git show`'s). */
export function parseNameStatus(out: string): GitFile[] {
  const files = new Map<string, GitFile>()
  const fields = out.split('\0')
  for (let i = 0; i + 1 < fields.length; i++) {
    const letter = fields[i].trim()[0]
    if (!letter) continue
    if (letter === 'R' || letter === 'C') {
      const oldPath = fields[++i]
      const path = fields[++i]
      files.set(path, letter === 'R' ? { path, oldPath, status: 'renamed', staged: false } : { path, status: 'added', staged: false })
      continue
    }
    const path = fields[++i]
    // A conflicted file is listed twice (U, then M): the conflict is what matters.
    if (files.get(path)?.status === 'conflicted') continue
    const status: GitFileStatus = letter === 'A' ? 'added' : letter === 'D' ? 'deleted' : letter === 'U' ? 'conflicted' : 'modified'
    files.set(path, { path, status, staged: false })
  }
  return [...files.values()]
}

/** Commits from `git log -z --format=%H%x1f%ct%x1f%s`, marked by whether a remote has them. */
export function parseCommits(out: string, unpushed: ReadonlySet<string>): BranchCommit[] {
  return out
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [sha, seconds, ...subject] = line.trim().split('\x1f')
      return { sha, at: Number(seconds) * 1000, subject: subject.join('\x1f'), pushed: !unpushed.has(sha) }
    })
}

const sorted = (files: GitFile[]) => files.sort((a, b) => a.path.localeCompare(b.path))

const isCommit = (cwd: string, ref: string) =>
  git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).then(
    () => true,
    () => false
  )

/**
 * Where a session's branch started: its separate copy's base, else the remote branch of the branch checked out (git
 * still names one deleted since), else the repository's default. Unset when that is only the branch itself (no remote).
 */
async function startOf(cwd: string, base: string | undefined, { branch, upstream }: { branch: string | null; upstream?: string }): Promise<string | undefined> {
  // A copy made from a detached HEAD before its commit was kept: HEAD here is the copy's own last commit.
  if (base && base !== 'HEAD') return base
  if (upstream && (await isCommit(cwd, upstream))) return upstream
  const fallback = await defaultBase(cwd)
  return fallback === 'HEAD' || fallback === branch ? undefined : fallback
}

/**
 * Everything the branch changed since it left `target` (the user's choice; unset: where it started), committed or not,
 * and the branch's commits: a separate copy's since its base, whatever the target; else since the target. A target git cannot compare with gives `error`.
 */
export async function branchChanges(cwd: string, opts: { base?: string; target?: string }): Promise<BranchChanges> {
  const status = parseStatus(await git(cwd, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']))
  // No commit yet: every file is uncommitted, and there is nothing to compare with.
  if (!status.head) return { files: sorted(status.files), commits: [] }
  const start = await startOf(cwd, opts.base, status)
  const target = opts.target ?? start
  // Either may be gone (a merged branch deleted): the commits are then counted from the other.
  const [startExists, targetExists] = await Promise.all([start ? isCommit(cwd, start) : false, target ? isCommit(cwd, target) : false])
  const ownBase = !!opts.base && start === opts.base
  const since = startExists && (ownBase || !targetExists) ? start : targetExists ? target : undefined
  const commits = since ? await branchCommits(cwd, since) : []
  if (target && !targetExists) {
    return { target, files: [], commits, error: `Could not read the changes since ${target}: the branch is not in this repository any more.` }
  }
  const from = (await runTool('git', ['merge-base', target ?? 'HEAD', 'HEAD'], cwd, { ok: [1] })).trim()
  if (!from) return { target, files: [], commits, error: `Could not read the changes since ${target}: it has no commit in common with this branch.` }
  const [names, numstat] = await Promise.all([
    git(cwd, ['diff', from, '--name-status', '-z', '-M']),
    git(cwd, ['diff', from, '--numstat', '-z', '-M'])
  ])
  const counts = parseNumstat(numstat)
  const files = new Map(parseNameStatus(names).map((f): [string, GitFile] => [f.path, { ...f, ...counts.get(f.path) }]))
  for (const file of status.files) if (file.status === 'untracked') files.set(file.path, file)
  return { target, from, files: sorted([...files.values()]), commits }
}

async function branchCommits(cwd: string, since: string): Promise<BranchCommit[]> {
  const max = `--max-count=${MAX_COMMITS}`
  const [log, unpushed] = await Promise.all([
    git(cwd, ['log', '-z', max, '--format=%H%x1f%ct%x1f%s', `${since}..HEAD`, '--']),
    git(cwd, ['rev-list', 'HEAD', `^${since}`, '--not', '--remotes', '--'])
  ])
  return parseCommits(log, new Set(unpushed.split('\n').filter(Boolean)))
}

/** `git show` of a commit against the one before it (a merge: against the branch it was made on). */
const show = (cwd: string, commit: string, format: string[], paths: string[] = []) =>
  git(cwd, ['show', '--format=', '-m', '--first-parent', '-M', ...format, sha(commit), '--', ...paths])

/** Only ids git gave reach its command line. */
function sha(id: string): string {
  if (!/^[0-9a-f]{7,64}$/.test(id)) throw new Error('That commit does not exist.')
  return id
}

/** The files of one commit. */
export async function commitFiles(cwd: string, commit: string): Promise<GitFile[]> {
  const [names, numstat] = await Promise.all([show(cwd, commit, ['--name-status', '-z']), show(cwd, commit, ['--numstat', '-z'])])
  const counts = parseNumstat(numstat)
  return sorted(parseNameStatus(names).map((f) => ({ ...f, ...counts.get(f.path) })))
}

/** Unified diff of one file in a commit, or in the folder since `range.from`. */
export function rangeDiff(cwd: string, file: GitFile, range: DiffRange): Promise<string> {
  const paths = file.oldPath ? [file.oldPath, file.path] : [file.path]
  if ('commit' in range) return show(cwd, range.commit, ['--patch'], paths)
  return git(cwd, ['diff', sha(range.from), '-M', '--', ...paths])
}

/**
 * The branches to compare with, the latest worked on first: the remotes' by their full name ("origin/main"), and the
 * local ones that no remote has.
 */
export async function compareBranches(cwd: string): Promise<string[]> {
  const out = await git(cwd, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(symref)', 'refs/heads', 'refs/remotes'])
  return parseBranches(out)
}

export function parseBranches(out: string): string[] {
  const refs = out
    .split('\n')
    .map((line) => line.split('\t'))
    // origin/HEAD only points at another branch of the list.
    .filter(([ref, symref]) => ref && !symref)
    .map(([ref]) => ref)
  const remote = new Set(refs.filter((r) => r.startsWith('refs/remotes/')).map((r) => r.split('/').slice(3).join('/')))
  return refs.flatMap((ref) => {
    if (ref.startsWith('refs/remotes/')) return [ref.slice('refs/remotes/'.length)]
    const name = ref.slice('refs/heads/'.length)
    return remote.has(name) ? [] : [name]
  })
}

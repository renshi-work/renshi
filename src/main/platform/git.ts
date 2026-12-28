import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { GithubRepo } from '../../shared/core/projects'
import { adoptUserPath, findOnPath, ghInstallHint, installCommand, spawnable, toolPath } from './index'
import { errorMessage } from '../../shared/core/errors'
import { FILES_FOLDERS } from '../../shared/core/legacy-names'

/** Where git and gh are: git honours the path set in Settings; gh is optional and only looked up on the PATH. */
export const toolBinary = async (cmd: 'git' | 'gh') => (cmd === 'git' ? toolPath('git') : ((await findOnPath('gh')) ?? 'gh'))

/** Why a missing git or gh cannot run, with how to install gh on this OS. */
export const missingTool = (cmd: 'git' | 'gh') =>
  cmd === 'gh' ? `The GitHub CLI (gh) is not installed. Install it (${ghInstallHint()}), then run "gh auth login".` : `git is not installed. Install it (${installCommand('git')}).`

/** Runs git or gh and resolves with its stdout, trimmed; rejects with the tool's own error text. */
const exec = (cmd: 'git' | 'gh', args: string[], opts: { cwd?: string; timeout?: number } = {}) => runTool(cmd, args, opts.cwd, { trim: true, timeout: opts.timeout })

export const git = (cwd: string, args: string[], timeout?: number) => exec('git', ['-C', cwd, ...args], { timeout })

/**
 * Runs git or gh in `cwd` (the app's own when unset) and resolves with its stdout: untouched unless `trim` (the
 * session's workspace reads diffs and files as they are), an exit code in `ok` still resolves (`git diff --no-index`
 * exits 1), `input` goes to stdin, `env` is added to the app's; rejects with the tool's own error text.
 */
export async function runTool(
  cmd: 'git' | 'gh',
  args: string[],
  cwd: string | undefined,
  opts: { ok?: number[]; input?: string; timeout?: number; trim?: boolean; env?: Record<string, string> } = {}
): Promise<string> {
  await adoptUserPath()
  const s = spawnable(await toolBinary(cmd), args)
  return new Promise((done, fail) => {
    const child = execFile(
      s.command,
      s.args,
      {
        cwd,
        windowsHide: true,
        windowsVerbatimArguments: s.windowsVerbatimArguments,
        timeout: opts.timeout ?? 30_000,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        // Never wait on a credential prompt nobody can see.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', NO_COLOR: '1', ...opts.env }
      },
      (err, stdout, stderr) => {
        const out = opts.trim ? stdout.trim() : stdout
        if (!err) return done(out)
        const code = (err as NodeJS.ErrnoException).code
        if (code === 'ENOENT') return fail(new Error(missingTool(cmd)))
        if (typeof code === 'number' && opts.ok?.includes(code)) return done(out)
        fail(new Error((stderr || err.message).trim().replace(/^(fatal|error): /, '')))
      }
    )
    // Git may exit before reading its input (EPIPE): its exit code and stderr, in the callback above, are the result.
    child.stdin?.on('error', () => {})
    if (opts.input !== undefined) child.stdin?.end(opts.input)
  })
}

/** Runs the GitHub CLI with the user's sign-in. */
export const gh = (args: string[], timeout?: number) => exec('gh', args, { timeout })

/**
 * The main checkout of the repository containing `path`, or null outside git.
 * Resolves through worktrees: a path in a linked worktree gives the main checkout.
 */
export async function mainCheckout(path: string): Promise<string | null> {
  try {
    const common = await git(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    // Git prints forward slashes on Windows too (C:/repo/.git); resolve() gives the OS form.
    if (basename(common) === '.git') return resolve(dirname(common))
    return resolve(await git(path, ['rev-parse', '--show-toplevel']))
  } catch {
    return null
  }
}

/** True when `path` is itself the top of a git working tree. */
/** Folders the app or the agents write in a checkout, and installed packages: never worth listing as local files. */
const GENERATED = new RegExp(`(^|/)(node_modules|\\.context|${FILES_FOLDERS.map((f) => f.replace('.', '\\.')).join('|')}|\\.playwright-mcp)/`)

/**
 * The git-ignored files and folders of a checkout (a fully ignored folder as one `dir/` entry): what a
 * fresh worktree of it lacks, such as .env. Installed packages and the app's own folders are left out.
 */
export async function ignoredFiles(root: string, max = 60): Promise<{ files: string[]; more: number }> {
  const out = await exec('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--no-empty-directory'], { cwd: root })
  const all = out.split('\n').map((l) => l.trim()).filter((l) => l && !GENERATED.test(`/${l}`))
  return { files: all.slice(0, max), more: Math.max(0, all.length - max) }
}

export async function isRepoRoot(path: string): Promise<boolean> {
  try {
    return resolve(await git(path, ['rev-parse', '--show-toplevel'])) === resolve(path)
  } catch {
    return false
  }
}

/** "owner/repo" from a GitHub URL, SSH remote or the short form itself. */
export function parseGithub(input: string): string | undefined {
  const text = input.trim().replace(/\/+$/, '').replace(/\.git$/, '')
  const match = /github\.com[/:]([\w.-]+)\/([\w.-]+)$/.exec(text) ?? /^([\w.-]+)\/([\w.-]+)$/.exec(text)
  return match ? `${match[1]}/${match[2]}` : undefined
}

export async function githubSlug(root: string): Promise<string | undefined> {
  try {
    const url = await git(root, ['remote', 'get-url', 'origin'])
    return url.includes('github.com') ? parseGithub(url) : undefined
  } catch {
    return undefined
  }
}

const verify = (root: string, ref: string) =>
  git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(
    () => true,
    () => false
  )

/**
 * What a new worktree branches from: the configured branch (preferring its
 * remote copy), else the remote's default branch, else the current branch.
 */
export async function defaultBase(root: string, configured?: string): Promise<string> {
  const wanted = configured?.trim()
  if (wanted) {
    if (!wanted.startsWith('origin/') && (await verify(root, `origin/${wanted}`))) return `origin/${wanted}`
    return wanted
  }
  try {
    return await git(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  } catch {
    /* no remote HEAD recorded */
  }
  for (const ref of ['origin/main', 'origin/master']) if (await verify(root, ref)) return ref
  try {
    const current = await git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])
    return current === 'HEAD' ? 'HEAD' : current
  } catch {
    return 'HEAD'
  }
}

/**
 * `defaultBase` as a separate copy keeps it: on a detached HEAD, the commit it stands for, since "HEAD" in the copy is
 * the copy's own last commit.
 */
export async function worktreeBase(root: string, configured?: string): Promise<string> {
  const base = await defaultBase(root, configured)
  return base === 'HEAD' ? git(root, ['rev-parse', '--verify', 'HEAD^{commit}']) : base
}

/** A branch name as the lists show it, without "origin/". */
export const branchLabel = (ref: string) => ref.replace(/^origin\//, '')

/**
 * What a new branch starts from when the user picked `name` (as the lists show it): on origin and locally, origin's
 * unless the local one has commits origin lacks; on one side only, that side. Throws when it is on neither.
 */
export async function pickedBase(root: string, name: string): Promise<string> {
  const [local, remote] = await Promise.all([verify(root, `refs/heads/${name}`), verify(root, `refs/remotes/origin/${name}`)])
  if (local && remote) {
    const ahead = await git(root, ['rev-list', '--count', `refs/remotes/origin/${name}..refs/heads/${name}`]).catch(() => '0')
    return Number(ahead) > 0 ? name : `origin/${name}`
  }
  if (remote) return `origin/${name}`
  if (local) return name
  throw new Error(`The branch ${name} to start from no longer exists. Choose another one.`)
}

/** False for a repository with no commit yet (`git init` only): no branch to make a worktree from. */
export const hasCommits = (root: string) => verify(root, 'HEAD')

/**
 * Brings a remote base branch up to date; whether the remote answered. Offline or unauthenticated is fine: the last
 * fetched commit is used. A local base has nothing to fetch.
 */
export async function fetchBase(root: string, base: string): Promise<boolean> {
  if (!base.startsWith('origin/')) return true
  return git(root, ['fetch', 'origin', base.slice('origin/'.length)], 20_000).then(
    () => true,
    () => false
  )
}

/** Local and origin branches, without the "origin/" prefix, sorted and deduplicated. */
export async function listBranches(root: string): Promise<string[]> {
  const out = await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin']).catch(() => '')
  const names = out
    .split('\n')
    .map((ref) => ref.trim().replace(/^origin\//, ''))
    .filter((ref) => ref && ref !== 'HEAD' && ref !== 'origin')
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

/** A branch name as the branch lists show it (no "origin/"), and where it is. */
export interface BranchRef {
  name: string
  /** `refs/heads/<name>` exists. */
  local: boolean
  /** `refs/remotes/origin/<name>` exists. */
  remote: boolean
}

/** Local and origin branches, sorted by name; rejects with git's words (unlike `listBranches`). */
export async function branchRefs(root: string): Promise<BranchRef[]> {
  const out = await git(root, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin'])
  const refs = new Map<string, BranchRef>()
  for (const line of out.split(/\r?\n/)) {
    const ref = line.trim()
    const local = ref.startsWith('refs/heads/')
    const name = local ? ref.slice('refs/heads/'.length) : ref.startsWith('refs/remotes/origin/') ? ref.slice('refs/remotes/origin/'.length) : ''
    if (!name || (!local && name === 'HEAD')) continue
    const row = refs.get(name) ?? { name, local: false, remote: false }
    if (local) row.local = true
    else row.remote = true
    refs.set(name, row)
  }
  return [...refs.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** `git fetch origin` (remote branches only, nothing pruned, no local branch moved); whether the remote answered. */
export const fetchOrigin = (root: string): Promise<boolean> =>
  git(root, ['fetch', '--no-prune', 'origin'], 20_000).then(
    () => true,
    () => false
  )

export const branchExists = (root: string, branch: string) =>
  git(root, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).then(
    () => true,
    () => false
  )

/** Makes a branch; fails when one of that name exists. */
export async function createBranch(root: string, branch: string, base: string): Promise<void> {
  // --no-track: a plain `git push` must never target the base branch.
  await git(root, ['branch', '--no-track', branch, base])
}

/**
 * Checks `branch` out in `path`, a new or empty folder; with `track` (a remote branch), makes `branch` there first,
 * following it. Never forced: git refuses a branch checked out elsewhere.
 */
export async function addWorktree(root: string, path: string, branch: string, { track }: { track?: string } = {}): Promise<void> {
  const args = track ? ['--track', '-b', branch, path, track] : [path, branch]
  // In English whatever the user's language: git translates the lock's reason, which `worktreeAt` reads, and its refusals, which `pickUpWorktree` reads.
  await runTool('git', ['-C', root, 'worktree', 'add', '--quiet', ...args], undefined, { timeout: 120_000, env: { LANGUAGE: 'en' } })
}

/** A real path, or undefined when nothing is there. */
const realPath = (p: string) => {
  try {
    return realpathSync.native(p)
  } catch {
    return undefined
  }
}

/** One of a repository's worktrees, the main folder included (`git worktree list`). */
export interface WorktreeEntry {
  /** Its folder, links resolved (git's own path when the folder is gone). */
  path: string
  /** The branch checked out there; none when detached or bare. */
  branch?: string
  detached: boolean
  /** Its folder is gone: git still holds its branch until it is pruned. */
  prunable: boolean
  /** Why git locked it ("initializing" while it is made); undefined when not locked or locked with no reason. */
  locked?: string
}

/** Every worktree of the repository, the main folder first. Rejects with git's words. */
export async function listWorktrees(root: string): Promise<WorktreeEntry[]> {
  const out = await git(root, ['worktree', 'list', '--porcelain'])
  return out
    .split(/\r?\n\r?\n/)
    .map((entry) => entry.split(/\r?\n/))
    .flatMap((lines) => {
      const value = (key: string) => lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1)
      const has = (key: string) => lines.some((l) => l === key || l.startsWith(`${key} `))
      // Git lists real paths, with forward slashes on Windows too.
      const listed = value('worktree')
      if (!listed) return []
      return [
        {
          path: realPath(listed) ?? listed,
          branch: value('branch')?.replace('refs/heads/', ''),
          detached: has('detached'),
          prunable: has('prunable'),
          locked: value('locked')
        }
      ]
    })
}

/** The worktree of the repository at that folder, if it is one. `unfinished`: git stopped while making it. */
export async function worktreeAt(root: string, path: string): Promise<{ branch?: string; unfinished: boolean } | undefined> {
  const at = realPath(path)
  if (!at) return undefined
  const found = (await listWorktrees(root)).find((w) => w.path === at)
  return found && { branch: found.branch, unfinished: found.locked === 'initializing' }
}

/** The worktree holds changes, or git could not tell (kept, to be safe). A folder removed outside Renshi holds nothing. */
export const worktreeDirty = (cwd: string): Promise<boolean> =>
  existsSync(cwd)
    ? git(cwd, ['status', '--porcelain']).then(
        (out) => out !== '',
        () => true
      )
    : Promise.resolve(false)

export async function removeWorktree(root: string, path: string): Promise<void> {
  await git(root, ['worktree', 'remove', '--force', path], 60_000).catch(() => {})
  // A folder deleted by hand leaves a stale entry behind.
  await git(root, ['worktree', 'prune']).catch(() => {})
}

export async function deleteBranch(root: string, branch: string): Promise<void> {
  await git(root, ['branch', '-D', branch]).catch(() => {})
}

/** Renames a branch. An upstream of the old name (the placeholder pushed early) is dropped: the next push sets one. */
export async function renameBranch(cwd: string, from: string, to: string): Promise<void> {
  await git(cwd, ['branch', '-m', from, to])
  const merge = await git(cwd, ['config', `branch.${to}.merge`]).catch(() => '')
  if (merge === `refs/heads/${from}`) await git(cwd, ['branch', '--unset-upstream', to]).catch(() => {})
}

/** Lowercase words joined by dashes, cut at a word boundary. */
export function slugify(text: string, max = 40): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug.length <= max) return slug
  const cut = slug.slice(0, max)
  return cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut
}

// ---- GitHub CLI --------------------------------------------------------------

/** A network that cannot be reached, in git's or gh's words (gh writes Go's). */
export const OFFLINE =
  /could not resolve host|failed to connect|couldn't connect|connection (timed out|refused|reset)|network is (unreachable|down)|operation timed out|no route to host|no such host|i\/o timeout|context deadline exceeded|TLS handshake timeout/i

/** Why the GitHub CLI is not ready. */
export type GithubProblem = 'missing' | 'signed-out' | 'expired' | 'offline'

/** Why gh failed, when its words say so: no network, a sign-in expired or revoked, or none. */
export function knownGhProblem(message: string): Exclude<GithubProblem, 'missing'> | undefined {
  if (OFFLINE.test(message)) return 'offline'
  if (/HTTP 401|Bad credentials/i.test(message)) return 'expired'
  if (/gh auth login|GH_TOKEN environment variable|not logged in/i.test(message)) return 'signed-out'
  return undefined
}

/** The same, an unknown failure counting as signed out (signing in fixes most). */
export const ghProblem = (message: string): Exclude<GithubProblem, 'missing'> => knownGhProblem(message) ?? 'signed-out'

let signedIn: Promise<{ login: string } | { problem: GithubProblem }> | null = null

/** The account gh is signed in with, or why there is none: gh missing, signed out, a sign-in expired, or offline. */
export function githubSignIn(refresh = false): Promise<{ login: string } | { problem: GithubProblem }> {
  if (!signedIn || refresh) {
    signedIn = (async () => {
      await adoptUserPath()
      if (!(await findOnPath('gh'))) return { problem: 'missing' as const }
      try {
        const login = await exec('gh', ['api', 'user', '--jq', '.login'], { timeout: 15_000 })
        return login ? { login } : { problem: 'signed-out' as const }
      } catch (err) {
        const message = errorMessage(err)
        return { problem: message === missingTool('gh') ? 'missing' : ghProblem(message) }
      }
    })()
  }
  return signedIn
}

export const githubUser = (refresh = false): Promise<string | null> => githubSignIn(refresh).then((s) => ('login' in s ? s.login : null))

/**
 * What the signed-in account may do on a GitHub repository: `none` when GitHub shows it no such repository, `expired`
 * when GitHub no longer takes its sign-in; undefined when it does not answer.
 */
export async function githubRepoAccess(slug: string): Promise<'push' | 'read' | 'none' | 'expired' | undefined> {
  try {
    const push = await exec('gh', ['api', `repos/${slug}`, '--jq', '.permissions.push'], { timeout: 15_000 })
    return push === 'true' ? 'push' : 'read'
  } catch (err) {
    const message = errorMessage(err)
    if (knownGhProblem(message) === 'expired') return 'expired'
    return /HTTP 404|Not Found/i.test(message) ? 'none' : undefined
  }
}

export async function githubRepos(): Promise<{ repos: GithubRepo[]; error?: string }> {
  try {
    const out = await exec(
      'gh',
      [
        'api',
        'user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member',
        '--jq',
        '[.[] | {nameWithOwner: .full_name, description, url: .html_url, updatedAt: .updated_at}]'
      ],
      { timeout: 30_000 }
    )
    void githubUser()
    return { repos: JSON.parse(out) as GithubRepo[] }
  } catch (err) {
    const message = errorMessage(err)
    return {
      repos: [],
      error: /auth login|not logged|authenticat/i.test(message)
        ? 'Sign in to the GitHub CLI to list your repositories: run "gh auth login" in a terminal.'
        : message
    }
  }
}

/** Clones with the GitHub CLI when it can (it carries the user's auth), else with plain git. */
export async function clone(repo: string, dest: string): Promise<void> {
  const slug = parseGithub(repo)
  const isUrl = /^(https?:\/\/|git@|ssh:\/\/)/.test(repo.trim())
  if (slug && (await githubUser())) {
    await exec('gh', ['repo', 'clone', slug, dest], { timeout: 15 * 60_000 })
    return
  }
  const url = isUrl ? repo.trim() : slug ? `https://github.com/${slug}.git` : repo.trim()
  await exec('git', ['clone', url, dest], { timeout: 15 * 60_000 })
}

/** The folder name a clone of `repo` gets. */
export function repoName(repo: string): string {
  return (
    repo
      .trim()
      .replace(/\/+$/, '')
      .replace(/\.git$/, '')
      .split(/[/:]/)
      .pop() || 'repo'
  )
}

/**
 * What is checked out in `dir`: the branch, or "<short sha> (detached)". Read from HEAD without running git, so the
 * briefing can say it synchronously. Undefined outside a repository.
 */
export function checkedOut(dir: string): string | undefined {
  try {
    let gitDir = join(dir, '.git')
    if (statSync(gitDir).isFile()) gitDir = resolve(dir, readFileSync(gitDir, 'utf8').trim().replace(/^gitdir:\s*/, ''))
    const head = readFileSync(join(gitDir, 'HEAD'), 'utf8').trim()
    if (head.startsWith('ref: refs/heads/')) return head.slice('ref: refs/heads/'.length)
    return /^[0-9a-f]{7,}$/.test(head) ? `${head.slice(0, 7)} (detached)` : undefined
  } catch {
    return undefined
  }
}

/** Whether `dir` or a folder above it holds a repository (`.git`, a folder or a worktree's file). */
function insideRepo(dir: string): boolean {
  for (let at = resolve(dir); ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true
    if (dirname(at) === at) return false
  }
}

/**
 * Whether git tracks a file under `path` (relative to `cwd`), synchronously, for the launch's one-time moves
 * (`sessions/legacy-files-folder.ts`). False outside a repository (git is not even run, so no install prompt appears
 * where it is missing) and whenever git cannot tell.
 */
export function gitTracksSync(cwd: string, path: string): boolean {
  if (!insideRepo(cwd)) return false
  try {
    const out = execFileSync('git', ['-C', cwd, 'ls-files', '-z', '--', path], { encoding: 'utf8', timeout: 5_000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    return out.length > 0
  } catch {
    return false
  }
}

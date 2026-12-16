import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { homeDir, userData } from '../electron'
import { APP_ENTRIES, APP_MANIFEST, type AppManifest, type AppRepository, type AppRepositoryProblem, type AppVersion } from '../../shared'
import { git, githubUser, toolBinary } from '../../../../main/platform/git'
import { adoptUserPath, spawnable } from '../../../../main/platform'
import { iconUrl, parseManifest } from '../build/compile'
import { isLicenseFile } from '../marketplace/facts'
import { publishable } from './folders'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * The Git repositories apps are shared from. Each has a bare copy in `<userData>/app-repos/<id>/`: nothing is ever
 * checked out, so fetching cannot change or run anything. Files are read from Git and written to it byte for byte
 * (a migration's hash must be the same on every computer), without the user's hooks, filters or symbolic links.
 *
 * An app is a top-level folder of the default branch (or the whole repository: `ROOT_APP`). A version is an annotated
 * tag `<app>@<version>`: who published it, when, and "What's new" as its message. An app nobody tagged yet (pushed by
 * hand) is at its package.json's version, as the branch has it.
 */

export const reposDir = () => join(userData(), 'app-repos')
const repoDir = (id: string) => join(reposDir(), id)

// `refs/vqa/`: keeps its vQA name, the refs of the bare copies made before the rename.
const HEAD = 'refs/vqa/head'
/** The published tags, apart from `refs/tags`: a tag made here and never pushed is no version. */
const TAGS = 'refs/vqa/tags'
/** The name of an app that is its whole repository. */
export const ROOT_APP = 'app'
const NETWORK_TIMEOUT = 120_000

// ---- running git --------------------------------------------------------------------------------

interface RunOptions {
  input?: Buffer | string
  timeout?: number
}

/** Never waits for a password in SSH; a command the user set for Git stays theirs. */
let sshCommand: Promise<Record<string, string>> | undefined
const sshEnv = () =>
  (sshCommand ??= (async () => {
    const own = process.env.GIT_SSH_COMMAND || process.env.GIT_SSH || (await git(homeDir(), ['config', '--global', 'core.sshCommand']).catch(() => ''))
    return (own ? {} : { GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' }) as Record<string, string>
  })())

/** `dir` is a Git folder: a bare copy, or an app's `.git`. */
async function runGit(dir: string, args: string[], { input, timeout = 60_000 }: RunOptions = {}): Promise<Buffer> {
  await adoptUserPath()
  const s = spawnable(await toolBinary('git'), ['--git-dir', dir, ...args])
  const ssh: Record<string, string> = await sshEnv()
  return new Promise((resolve, reject) => {
    const child = execFile(
      s.command,
      s.args,
      {
        windowsHide: true,
        windowsVerbatimArguments: s.windowsVerbatimArguments,
        timeout,
        encoding: 'buffer',
        maxBuffer: 256 * 1024 * 1024,
        env: {
          ...process.env,
          // Its messages are read (`problemOf`), and nobody is there to answer a question.
          LC_ALL: 'C',
          GIT_TERMINAL_PROMPT: '0',
          GIT_ASKPASS: '',
          SSH_ASKPASS: '',
          GCM_INTERACTIVE: 'never',
          ...ssh
        }
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout)
        reject(new Error(String(stderr).trim() || (err.killed ? 'Connection timed out' : err.message), { cause: err }))
      }
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

const gitText = async (dir: string, args: string[], options?: RunOptions) => (await runGit(dir, args, options)).toString('utf8').trim()

/** On GitHub, the account `gh` is signed in with: no other credential of the computer is asked. */
async function signIn(url: string): Promise<string[]> {
  if (!/^https:\/\/github\.com\//i.test(url)) return []
  if (!((await githubUser()) ?? (await githubUser(true)))) return []
  const gh = (await toolBinary('gh')).replaceAll('\\', '/').replaceAll("'", `'\\''`)
  const key = 'credential.https://github.com.helper'
  return ['-c', `${key}=`, '-c', `${key}=!'${gh}' auth git-credential`]
}

// ---- addresses ------------------------------------------------------------------------------------

export interface RepositoryAddress extends AppRepository {
  /** "acme/renshi-apps", or the address without its protocol. */
  name: string
  /** `owner/repo` on GitHub. */
  github?: string
}

/** A link as someone pastes it: GitHub's (a page inside the repository too), `owner/repo`, any Git address. */
export function parseAddress(text: string): RepositoryAddress | undefined {
  const link = text.trim().replace(/^(?=[\w-]+(\.[\w-]+)+(:\d+)?\/)/, 'https://')
  const github = /^(?:https?:\/\/(?:[^@/]*@)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@github\.com[/:])?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(link)
  if (github && !github[2].startsWith('.')) {
    const slug = `${github[1]}/${github[2]}`
    const ssh = /^(ssh:\/\/)?git@/i.test(link)
    // The same on every computer, whatever the case typed; an owner holds no dot.
    return { id: slug.replace('/', '.').toLowerCase(), name: slug, github: slug, url: ssh ? `git@github.com:${slug}.git` : `https://github.com/${slug}.git` }
  }
  if (!/^(https?|ssh|git|file):\/\/\S+$/i.test(link) && !/^[\w.-]+@[\w.-]+:\S+$/.test(link) && !/^(\/|[a-z]:[\\/])/i.test(link)) return undefined
  // A password in an address stays out of the settings; Git asks the computer's own sign-in.
  const url = link.replace(/^(https?:\/\/)[^@/]*@/i, '$1').replace(/[/\\]+$/, '')
  const name = url
    .replace(/^\w+:\/\//, '')
    .replace(/^[^@/]*@/, '')
    .replace(/\.git$/, '')
  const id = name
    .toLowerCase()
    .replace(/[^\w.-]+/g, '_')
    .replace(/^[_.]+/, '')
    .slice(-80)
  return id ? { id: `git_${id}`, name, url } : undefined
}

/** Whether anyone can read a repository: asked as a stranger would. Unknown addresses are not (a company's own host). */
export async function isPublic({ url }: AppRepository): Promise<boolean> {
  const at = /^(?:https?:\/\/|ssh:\/\/)?(?:[^@/]*@)?((?:github|gitlab)\.com|bitbucket\.org)[/:](.+?)(?:\.git)?$/i.exec(url)
  if (!at) return false
  const answer = await fetch(`https://${at[1]}/${at[2]}.git/info/refs?service=git-upload-pack`, { credentials: 'omit', signal: AbortSignal.timeout(15_000) })
  return answer.ok
}

/** A repository's address as people read it. */
export const addressOf = (repository: AppRepository): RepositoryAddress => parseAddress(repository.url) ?? { ...repository, name: repository.url }

// ---- what went wrong ------------------------------------------------------------------------------

const OFFLINE = /could not resolve host|failed to connect|couldn't connect|connection (timed out|refused|reset)|network is (unreachable|down)|operation timed out|no route to host/i
const NO_ACCESS =
  /authentication failed|could not read (username|password)|repository .*not found|not found|permission .*denied|permission denied|access denied|denied to|http (401|403)|returned error: (401|403|404)|does not (exist|appear to be a git repository)|host key verification failed|no such file|unable to find remote helper/i

/** Why a repository could not be reached; undefined for any other failure. */
export async function problemOf(err: unknown, address: RepositoryAddress): Promise<AppRepositoryProblem | undefined> {
  const message = errorMessage(err)
  if (OFFLINE.test(message)) return { problem: 'offline' }
  if (!NO_ACCESS.test(message)) return undefined
  const login = address.github ? await githubUser() : null
  return { problem: 'access', name: address.name, github: !!address.github, ...(login && { login }) }
}

/** What a host said when it refused a push, in its own words. */
export function hostWords(err: unknown): string {
  const message = errorMessage(err)
  const remote = [...message.matchAll(/^remote:\s*(.+)$/gm)].map((m) => m[1].replace(/^(error|fatal):\s*/i, '').trim()).filter(Boolean)
  const reason = /! \[[^\]]*\].*\((.+)\)/.exec(message)?.[1]
  return remote.join(' ') || reason || message.replace(/^(fatal|error): /, '').split('\n')[0]
}

// ---- fetching and reading -------------------------------------------------------------------------

const queues = new Map<string, Promise<unknown>>()
/** One thing at a time on a repository's copy. */
export function inTurn<T>(id: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(id) ?? Promise.resolve()).then(job, job)
  queues.set(
    id,
    next.catch(() => {})
  )
  return next
}

/** Brings a repository's copy up to date; its default branch. Throws what Git said (`problemOf`). */
export async function fetchRepository({ id, url }: AppRepository): Promise<string> {
  const dir = repoDir(id)
  if (!existsSync(join(dir, 'HEAD'))) {
    mkdirSync(dir, { recursive: true })
    await runGit(dir, ['init', '-q', '--bare', '--template='])
  }
  const auth = await signIn(url)
  const remote = await gitText(dir, [...auth, 'ls-remote', '--symref', '--', url, 'HEAD', 'refs/heads/*'], { timeout: NETWORK_TIMEOUT })
  const branches = [...remote.matchAll(/^[0-9a-f]+\s+refs\/heads\/(\S+)$/gm)].map((m) => m[1])
  // A server can name a default branch nobody pushed (an empty repository made with "master").
  const named = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(remote)?.[1]
  const branch = [named, 'main', 'master'].find((b) => b && branches.includes(b)) ?? branches[0]
  if (!branch) {
    // Empty, perhaps made again at the same address: what was there before must never be pushed to it.
    const refs = await gitText(dir, ['for-each-ref', '--format=delete %(refname)', 'refs/vqa'])
    if (refs) await runGit(dir, ['update-ref', '--stdin'], { input: `${refs}\n` })
    return 'main'
  }
  await runGit(dir, [...auth, 'fetch', '-q', '--no-tags', '--prune', '--', url, `+refs/heads/${branch}:${HEAD}`, `+refs/tags/*:${TAGS}/*`], {
    timeout: 10 * 60_000
  })
  return branch
}

export const forgetRepository = (id: string) => rmSync(repoDir(id), { recursive: true, force: true })

/** At launch: copies of links that were looked at and never added. */
export function pruneRepositories(known: string[]) {
  if (!existsSync(reposDir())) return
  for (const entry of readdirSync(reposDir(), { withFileTypes: true })) if (entry.isDirectory() && !known.includes(entry.name)) forgetRepository(entry.name)
}

/** One app of a repository, at its latest published version. */
export interface PublishedApp {
  /** Its name in the repository: its folder, and its tags'. */
  slug: string
  version: string
  at: number
  manifest: AppManifest
  icon?: string
  about?: string
  author?: string
  /** A license file at the root of the app's folder (`isLicenseFile`). */
  licenseFile?: boolean
  history: AppVersion[]
  /** The last change of the branch: `version` unless it was pushed by hand, without one. */
  changed: { by: string; at: number; version?: string }
}

interface TreeFile {
  mode: string
  path: string
  sha: string
}

const folderOf = (slug: string, root: boolean) => (root ? '' : slug)

/** Git's answer for each object asked ("<ref>:<path>", a sha); undefined where there is none. */
async function readBlobs(dir: string, objects: string[]): Promise<(Buffer | undefined)[]> {
  if (!objects.length) return []
  const out = await runGit(dir, ['cat-file', '--batch'], { input: `${objects.join('\n')}\n` })
  let at = 0
  return objects.map(() => {
    const end = out.indexOf(10, at)
    const header = out.toString('utf8', at, end)
    at = end + 1
    const size = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header)
    if (!size) return undefined
    const content = out.subarray(at, at + Number(size[2]))
    at += Number(size[2]) + 1
    return size[1] === 'blob' ? content : undefined
  })
}

const listed = (line: string) => /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]+)$/.exec(line)

async function listTree(dir: string, tree: string, deep: boolean) {
  const out = (await runGit(dir, ['ls-tree', '-z', ...(deep ? ['-r'] : []), tree])).toString('utf8')
  return out.split('\0').flatMap((line) => {
    const m = listed(line)
    return m ? [{ mode: m[1], type: m[2], sha: m[3], path: m[4] }] : []
  })
}

/** A path from a repository that stays inside the folder it is written to, on every system. */
const isSafe = (path: string) => path.split('/').every((part) => part && part !== '.' && part !== '..' && !/^\.git$/i.test(part) && !/[\\:]/.test(part))

async function appTree(dir: string, ref: string, folder: string): Promise<TreeFile[]> {
  // Regular files only: no symbolic links, no submodules.
  return (await listTree(dir, `${ref}:${folder}`, true)).filter((f) => /^100/.test(f.mode) && isSafe(f.path))
}

const hasApp = (names: string[]) => names.includes(APP_MANIFEST) && APP_ENTRIES.some((e) => names.includes(e))

const compareVersions = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })
export const isNewer = (version: string, than: string) => compareVersions(version, than) > 0

/** Every published version, by app. */
async function readVersions(dir: string): Promise<Map<string, AppVersion[]>> {
  const format = '%(objecttype)%00%(refname:lstrip=3)%00%(taggername)%00%(taggerdate:unix)%00%(contents)%01'
  const out = await gitText(dir, ['for-each-ref', `--format=${format}`, TAGS])
  const all = new Map<string, AppVersion[]>()
  for (const line of out.split('\u0001')) {
    const [type, name, by, date, contents] = line.trimStart().split('\0')
    const tag = /^([\w.-]+)@(\d+\.\d+\.\d+)$/.exec(name ?? '')
    if (type !== 'tag' || !tag) continue
    const news = contents
      .split('-----BEGIN ')[0]
      .split('\n')
      .map((l) => l.replace(/^[-*]\s+/, '').trim())
      .filter(Boolean)
    all.set(tag[1], [...(all.get(tag[1]) ?? []), { version: tag[2], by, at: Number(date) * 1000, news }])
  }
  for (const versions of all.values()) versions.sort((a, b) => compareVersions(b.version, a.version))
  return all
}

const refOf = (slug: string, version: AppVersion | undefined) => (version ? `${TAGS}/${slug}@${version.version}` : HEAD)

/** The apps a repository's copy holds. Reads Git only: nothing of them runs. */
export async function readApps(id: string): Promise<PublishedApp[]> {
  const dir = repoDir(id)
  const hasHead = await gitText(dir, ['rev-parse', '--verify', '-q', HEAD]).then(Boolean, () => false)
  if (!hasHead) return []
  const top = await listTree(dir, HEAD, false)
  const root = await isOneApp(dir)
  let slugs = [ROOT_APP]
  if (!root) {
    const folders = top.filter((e) => e.type === 'tree' && /^\w[\w.-]*$/.test(e.path)).map((e) => e.path)
    const manifests = await readBlobs(
      dir,
      folders.map((f) => `${HEAD}:${f}/${APP_MANIFEST}`)
    )
    slugs = folders.filter((_, i) => manifests[i] && parseManifest(manifests[i].toString('utf8')))
  }
  const versions = await readVersions(dir)
  const apps = await Promise.all(slugs.map((slug) => readApp(dir, slug, root, versions.get(slug) ?? [])))
  return apps.filter((a) => !!a)
}

async function manifestAt(dir: string, object: string): Promise<AppManifest | undefined> {
  const [text] = await readBlobs(dir, [object])
  return text && parseManifest(text.toString('utf8'))
}

const revision = (dir: string, name: string) => gitText(dir, ['rev-parse', '--verify', '-q', name]).catch(() => '')

async function readApp(dir: string, slug: string, root: boolean, history: AppVersion[]): Promise<PublishedApp | undefined> {
  const ref = refOf(slug, history[0])
  const folder = folderOf(slug, root)
  const files = await appTree(dir, ref, folder).catch(() => [])
  const blob = (name: string | undefined) => files.find((f) => f.path.toLowerCase() === name?.replace(/^\.\//, '').toLowerCase())?.sha ?? 'none'
  if (!hasApp(files.map((f) => f.path))) return undefined
  const [text, about] = await readBlobs(dir, [blob(APP_MANIFEST), blob('readme.md')])
  const manifest = text && parseManifest(text.toString('utf8'))
  if (!manifest) return undefined
  const [icon] = await readBlobs(dir, [blob(manifest.icon)])
  const licenseFile = files.some((f) => !f.path.includes('/') && isLicenseFile(f.path))
  const [by, at] = (await gitText(dir, ['log', '-1', '--format=%an%x00%at', HEAD, '--', ...(folder ? [folder] : [])])).split('\0')
  return {
    slug,
    version: history[0]?.version ?? manifest.version ?? '1.0.0',
    at: history[0]?.at ?? Number(at) * 1000,
    manifest,
    ...(icon && manifest.icon && { icon: iconUrl(manifest.icon, icon) }),
    ...(about && { about: about.toString('utf8') }),
    author: manifest.author ?? history.at(-1)?.by ?? by,
    ...(licenseFile && { licenseFile }),
    history,
    changed:
      history[0] && (await revision(dir, `${ref}:${folder}`)) === (await revision(dir, `${HEAD}:${folder}`))
        ? { by: history[0].by, at: history[0].at, version: history[0].version }
        : { by, at: Number(at) * 1000 }
  }
}

/** Whether one app is the whole repository. */
async function isOneApp(dir: string): Promise<boolean> {
  if (!(await revision(dir, HEAD))) return false
  return hasApp((await listTree(dir, HEAD, false)).map((e) => e.path)) && !!(await manifestAt(dir, `${HEAD}:${APP_MANIFEST}`))
}
const isRoot = async (dir: string, slug: string) => slug === ROOT_APP && (await isOneApp(dir))

/** Whether a repository's copy holds one app at its root, with no room for another. */
export const isOneAppRepository = (id: string) => isOneApp(repoDir(id))

/** The files of a folder of a Git repository at a commit, by path. */
export async function filesAt(dir: string, ref: string, folder = ''): Promise<Map<string, Buffer>> {
  const files = await appTree(dir, ref, folder)
  const contents = await readBlobs(
    dir,
    files.map((f) => f.sha)
  )
  return new Map(files.map((f, i) => [f.path, contents[i] ?? Buffer.alloc(0)]))
}

/** An app's files, by path: as last published, or at a commit of its repository. */
export async function readFiles(id: string, slug: string, commit?: string): Promise<Map<string, Buffer>> {
  const dir = repoDir(id)
  const ref = commit ?? refOf(slug, (await readVersions(dir)).get(slug)?.[0])
  const files = await filesAt(dir, ref, folderOf(slug, await isRoot(dir, slug)))
  if (!files.size) throw new Error('The app is not in its repository any more.')
  return files
}

/** The commit a repository's copy is at; "" when it is empty. */
export const headCommit = (id: string) => revision(repoDir(id), HEAD)

/** Whether an app is still as it was at a commit of its repository. */
export async function isUnchanged(id: string, slug: string, commit: string): Promise<boolean> {
  const dir = repoDir(id)
  const folder = folderOf(slug, await isRoot(dir, slug))
  const tree = await revision(dir, `${HEAD}:${folder}`)
  return !!tree && !!commit && (await revision(dir, `${commit}:${folder}`)) === tree
}

/**
 * The names a new app cannot take in a repository: every file and folder it has (an app or not) and every app a version
 * was ever published of. Undefined when one app is the whole repository.
 */
export async function takenNames(id: string): Promise<Set<string> | undefined> {
  const dir = repoDir(id)
  if (await isOneApp(dir)) return undefined
  const top = (await headCommit(id)) ? (await listTree(dir, HEAD, false)).map((e) => e.path) : []
  return new Set([...top, ...(await readVersions(dir)).keys()].map((name) => name.toLowerCase()))
}

// ---- publishing -----------------------------------------------------------------------------------

export interface Publication {
  slug: string
  version: string
  files: Map<string, Buffer>
  /** The tag's message. */
  news: string
  /** The commit's first line. */
  title: string
  /** Who publishes when Git has no name on this computer. */
  user: string
}

/** The default branch moved, or the version exists, since the last fetch: fetch and look again. */
export class RepositoryMoved extends Error {}

/** The host took the changes and refused their tag: nobody is offered the version. */
export class Unlisted extends Error {
  constructor(
    readonly commit: string,
    reason: string
  ) {
    super(reason)
  }
}

export const hasVersion = async (id: string, slug: string, version: string) => !!(await revision(repoDir(id), `${TAGS}/${slug}@${version}`))

const quoted = (path: string) => `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`
const data = (content: Buffer | string) => {
  const bytes = Buffer.from(content)
  return [Buffer.from(`data ${bytes.length}\n`), bytes, Buffer.from('\n')]
}

/**
 * Publishes a version on top of the last fetch: one commit replacing the app's files and its tag, pushed together or
 * not at all; the commit. Nothing of it stays here when the push fails.
 */
export async function pushVersion(repository: AppRepository, branch: string, publication: Publication): Promise<string> {
  const { slug, version, files, news, title, user } = publication
  const dir = repoDir(repository.id)
  const parent = await gitText(dir, ['rev-parse', '--verify', '-q', HEAD]).catch(() => '')
  // `ROOT_APP` into an empty repository makes the app the whole repository.
  const folder = slug === ROOT_APP && (!parent || (await isOneApp(dir))) ? '' : `${slug}/`
  const config = (key: string) => gitText(dir, ['config', key]).catch(() => '')
  const clean = (text: string) => text.replace(/[<>\n]/g, '').trim()
  const person = `${clean((await config('user.name')) || user) || 'Renshi'} <${clean(await config('user.email')) || 'apps@renshi.invalid'}> ${Math.floor(Date.now() / 1000)} +0000`
  const tag = `${slug}@${version}`
  const draft = `refs/vqa/publish/${randomUUID()}`

  // What is there and can never come from an app (.github, links, files its .gitignore leaves out…) stays.
  const before = parent ? await appTree(dir, HEAD, folder.slice(0, -1)).catch(() => []) : []
  const isPublished = publishable(files)
  const modes = new Map(before.map((f) => [f.path, f.mode]))
  const stream: (Buffer | string)[] = [
    `commit ${draft}/commit\nmark :1\nauthor ${person}\ncommitter ${person}\n`,
    ...data(title),
    ...(parent ? [`from ${parent}\n`] : []),
    ...before.filter((f) => !files.has(f.path) && isPublished(f.path)).map((f) => `D ${quoted(folder + f.path)}\n`)
  ]
  for (const [path, content] of files) stream.push(`M ${modes.get(path) ?? '100644'} inline ${quoted(folder + path)}\n`, ...data(content))
  // fast-import names a tag's ref itself: refs/tags/<name>, removed below whatever happens.
  stream.push(`\ntag ${tag}\nfrom :1\ntagger ${person}\n`, ...data(news), 'done\n')

  try {
    await runGit(dir, ['fast-import', '--quiet', '--done', '--force'], { input: Buffer.concat(stream.map((s) => Buffer.from(s))) })
    const auth = await signIn(repository.url)
    const push = (...refs: string[]) =>
      runGit(dir, [...auth, '-c', 'core.hooksPath=/dev/null', 'push', '-q', '--no-verify', '--no-follow-tags', ...(refs.length > 1 ? ['--atomic'] : []), '--', repository.url, ...refs], {
        timeout: 10 * 60_000
      })
    const commit = await gitText(dir, ['rev-parse', `${draft}/commit`])
    const [commitRef, tagRef] = [`${draft}/commit:refs/heads/${branch}`, `refs/tags/${tag}:refs/tags/${tag}`]
    try {
      await push(commitRef, tagRef).catch(async (err) => {
        // Azure DevOps takes one after the other only. The branch first: a tag alone would offer a refused version.
        if (!/does not support --atomic/i.test(String(err))) throw err
        await push(commitRef)
        await push(tagRef)
      })
    } catch (err) {
      // The host may have taken it before the error (a tag refused alone, a connection that went).
      const taken = await fetchRepository(repository)
        .then(() => gitText(dir, ['merge-base', '--is-ancestor', commit, HEAD]))
        .then(
          () => true,
          () => false
        )
      if (taken) {
        if (!(await hasVersion(repository.id, slug, version))) {
          await push(tagRef).catch((refused) => {
            throw new Unlisted(commit, hostWords(refused))
          })
          await runGit(dir, ['update-ref', `${TAGS}/${tag}`, `refs/tags/${tag}`])
        }
        return commit
      }
      if (/fetch first|non-fast-forward|already exists|cannot lock ref|stale info|reference already exists/i.test(String(err))) throw new RepositoryMoved(hostWords(err), { cause: err })
      throw err
    }
    // As a fetch would leave it, so the new version shows even if the connection goes now.
    await runGit(dir, ['update-ref', HEAD, `${draft}/commit`])
    await runGit(dir, ['update-ref', `${TAGS}/${tag}`, `refs/tags/${tag}`])
    return commit
  } finally {
    await runGit(dir, ['update-ref', '-d', `${draft}/commit`]).catch(() => {})
    await runGit(dir, ['update-ref', '-d', `refs/tags/${tag}`]).catch(() => {})
  }
}

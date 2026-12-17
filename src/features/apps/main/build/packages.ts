import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOST_MODULES, hostModuleId } from '@renshi/app-sdk'
import { userData } from '../electron'
import { findOnPath, spawnable } from '../../../../main/platform'
import { errorMessage } from '../../../../shared/core/errors'
import { linkLeaving } from './links'

export { linkLeaving }

/**
 * The npm packages an app lists in its own package.json (`dependencies`), installed with the user's
 * npm into `<userData>/app-packages/<hash of the list>/`, never into the app's folder (an
 * artifact: node_modules would fill the Artifacts tree, and its installed copy would carry them). Views
 * asking for the same packages share one install; the bundler and server.ts resolve from there.
 *
 * Only registry packages come in (F15a): the app's specs are versions, ranges or tags; the whole tree is
 * resolved into a lock first and every package in it must be a tarball of a configured registry; then
 * `npm ci --ignore-scripts` unpacks exactly that lock, and no link may lead out of the folder. The packages
 * with install scripts are recorded in `.powers.json` (`{ scripts }`, and `uses`: what their code names, for the
 * server's tier); `runPackageScripts` runs them and marks the folder `.scripts-ran`, only once code the user trusts
 * needs them (an installed app, or a preview the user allowed: `server/server.ts`), never for a preview's alone.
 */

/** Listed so the package is complete, but Renshi gives its own to the app's pages. */
const PROVIDED = new Set<string>(HOST_MODULES)
/**
 * Renshi's own for server.ts (its server host has them: `host-entry.ts`), installed only beside other packages:
 * Drizzle's Postgres or MySQL drivers need theirs. The mail libraries speak over `mailConnection`.
 */
const SERVER_PROVIDED = new Set(['drizzle-orm', 'imapflow', 'nodemailer', 'postal-mime'])
/** npm's magic host: a lock's `resolved` there means "the configured registry". */
const NPM_REGISTRY = 'https://registry.npmjs.org/'
const QUIET = ['--no-audit', '--no-fund', '--loglevel=error']

const installing = new Map<string, Promise<string>>()

export interface AppPackages {
  /** The node_modules folder to resolve the view's packages from. */
  modules: string
  /** Its package.json, for `createRequire`. */
  manifest: string
}

/** What Renshi keeps about an install, in its `.powers.json`. */
export interface PackagesRecord {
  /** The packages (their folder names) with a preinstall, install or postinstall script, or a binding.gyp. */
  scripts: string[]
  /** What the packages' code names (`server/powers.ts`), scanned on first use; absent until then. */
  uses?: string[]
}

/** The view's packages, installed on first use; undefined when it lists none. */
export async function appPackages(dir: string): Promise<AppPackages | undefined> {
  const path = join(dir, 'package.json')
  if (!existsSync(path)) return undefined
  let pkg: { dependencies?: Record<string, string> }
  try {
    pkg = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new Error(`package.json is not valid JSON: ${errorMessage(err)}`, { cause: err })
  }
  const deps = Object.fromEntries(
    Object.entries(pkg.dependencies ?? {})
      .filter(([name]) => !PROVIDED.has(hostModuleId(name)))
      .sort(([a], [b]) => a.localeCompare(b))
  )
  if (!Object.keys(deps).some((name) => !SERVER_PROVIDED.has(name))) return undefined
  for (const [name, spec] of Object.entries(deps)) {
    const problem = dependencySpecProblem(name, spec)
    if (problem) throw new Error(problem)
  }
  const hash = createHash('sha256').update(JSON.stringify(deps)).digest('hex').slice(0, 16)
  const root = join(userData(), 'app-packages', hash)
  const result = { modules: join(root, 'node_modules'), manifest: join(root, 'package.json') }
  if (existsSync(join(root, '.installed'))) {
    if (!existsSync(join(root, '.powers.json'))) recordEarlierInstall(root)
    return result
  }
  let job = installing.get(hash)
  if (!job) {
    job = install(root, deps).then(() => root)
    installing.set(hash, job)
    job.finally(() => installing.delete(hash)).catch(() => {})
  }
  await job
  return result
}

async function install(root: string, deps: Record<string, string>) {
  await fetchPackages(root, deps)
  writeFileSync(join(root, '.installed'), `${new Date().toISOString()}\n`)
}

/**
 * Installs `deps` into `root` (emptied first) from the registry only, running no package's script, and
 * records the packages that have one. On any refusal or failure `root` is removed.
 */
export async function fetchPackages(root: string, deps: Record<string, string>): Promise<void> {
  const npm = await findOnPath('npm')
  if (!npm) throw new Error('package.json lists packages, but npm is not installed on this computer (it comes with Node.js).')
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  try {
    writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'renshi-app-packages', private: true, dependencies: deps }, null, 2)}\n`)
    await runNpm(npm, root, ['install', '--package-lock-only', '--ignore-scripts', ...QUIET])
    const lock: unknown = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
    const problem = lockProblem(lock, await registries(npm, root))
    if (problem) throw new Error(problem)
    await runNpm(npm, root, ['ci', '--ignore-scripts', ...QUIET])
    const link = linkLeaving(root)
    if (link) throw new Error(`${link} in the app's packages links outside them: an app's packages come only from the registry.`)
    writeRecord(root, { scripts: scriptedPackages(lock) })
  } catch (err) {
    rmSync(root, { recursive: true, force: true })
    throw err
  }
}

const rebuilding = new Map<string, Promise<void>>()

/** Runs the install scripts `.powers.json` names (`npm rebuild`), once; then the folder is marked `.scripts-ran`. */
export function runPackageScripts(root: string): Promise<void> {
  if (existsSync(join(root, '.scripts-ran'))) return Promise.resolve()
  let job = rebuilding.get(root)
  if (!job) {
    job = rebuild(root).finally(() => rebuilding.delete(root))
    rebuilding.set(root, job)
  }
  return job
}

/** Whether a packages folder has install scripts that did not run yet (what a preview asks the user before). */
export function scriptsToRun(root: string): string[] {
  if (existsSync(join(root, '.scripts-ran')) || !existsSync(join(root, '.powers.json'))) return []
  return packagesRecord(root).scripts
}

async function rebuild(root: string) {
  const { scripts } = packagesRecord(root)
  if (scripts.length) {
    const npm = await findOnPath('npm')
    if (!npm) throw new Error('package.json lists packages, but npm is not installed on this computer (it comes with Node.js).')
    await runNpm(npm, root, ['rebuild', ...scripts, '--foreground-scripts', ...QUIET])
  }
  writeFileSync(join(root, '.scripts-ran'), `${new Date().toISOString()}\n`)
}

/** A folder installed before scripts were recorded (they ran then): its record, read from npm's hidden lock. */
function recordEarlierInstall(root: string) {
  let lock: unknown
  try {
    lock = JSON.parse(readFileSync(join(root, 'node_modules', '.package-lock.json'), 'utf8'))
  } catch {
    lock = {}
  }
  writeRecord(root, { scripts: scriptedPackages(lock) })
  writeFileSync(join(root, '.scripts-ran'), `${new Date().toISOString()}\n`)
}

function writeRecord(root: string, record: PackagesRecord) {
  writeFileSync(join(root, '.powers.json'), `${JSON.stringify(record, null, 2)}\n`)
}

const names = (list: unknown): string[] | undefined => (Array.isArray(list) ? list.filter((name): name is string => typeof name === 'string') : undefined)

/** A packages folder's `.powers.json`. */
export function packagesRecord(root: string): PackagesRecord {
  const record = JSON.parse(readFileSync(join(root, '.powers.json'), 'utf8')) as Record<string, unknown>
  const uses = names(record.uses)
  return { scripts: names(record.scripts) ?? [], ...(uses && { uses }) }
}

/** Keeps what the packages' code names in their `.powers.json` (it never changes for one folder). */
export function savePackagesUses(root: string, uses: string[]) {
  writeRecord(root, { ...packagesRecord(root), uses })
}

function runNpm(npm: string, cwd: string, args: string[]): Promise<string> {
  const { command, args: argv, windowsVerbatimArguments } = spawnable(npm, args)
  return new Promise((resolve, reject) => {
    execFile(command, argv, { cwd, windowsVerbatimArguments, timeout: 300_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout)
      reject(new Error(`npm ${args[0]} failed: ${(stderr || err.message).trim().slice(-2000)}`, { cause: err }))
    })
  })
}

/** The registries the user's npm is configured with: the default one and any scope's. */
async function registries(npm: string, cwd: string): Promise<string[]> {
  const config = JSON.parse(await runNpm(npm, cwd, ['config', 'list', '--json'])) as Record<string, unknown>
  return Object.entries(config)
    .filter(([key, value]) => (key === 'registry' || /^@[^:]+:registry$/.test(key)) && typeof value === 'string')
    .map(([, value]) => value as string)
}

// ---- The rules (pure) ----

/** A name npm publishes under (`validate-npm-package-name`, old capitals allowed). */
const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i
const PART = '(?:0|[1-9]\\d*|[xX*])'
/** One comparator of a semver range: `^1.2.3`, `>=1`, `1.x`, `~1.2.0-beta.1`… */
const COMPARATOR = new RegExp(`^(?:[<>]=?|=|~>?|\\^)?v?${PART}(?:\\.${PART}(?:\\.${PART}(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?)?)?$`)
/** A dist-tag: npm treats a spec ending like an archive as a file. */
const TAG = /^[A-Za-z][A-Za-z0-9._-]*$/
const ARCHIVE = /\.(?:tgz|tar|tar\.gz)$/i

function isRange(spec: string): boolean {
  return spec.split('||').every((part) => {
    const range = part.trim().replace(/([<>=~^])\s+/g, '$1')
    if (!range) return true
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(range)
    return (hyphen ? [hyphen[1], hyphen[2]] : range.split(/\s+/)).every((comparator) => COMPARATOR.test(comparator))
  })
}

const isRegistrySpec = (spec: string) => !ARCHIVE.test(spec) && (isRange(spec) || TAG.test(spec))

/** Why an app's package.json may not list `name` at `spec`; undefined when it is a registry version. */
export function dependencySpecProblem(name: string, spec: string): string | undefined {
  if (!PACKAGE_NAME.test(name) || name.length > 214) return `package.json lists "${name}": it is not an npm package name.`
  const refused = `package.json lists ${name} as "${spec}": an app's packages come only from the npm registry (a version, a range or a tag, such as "^1.2.0").`
  if (spec.startsWith('npm:')) {
    const alias = spec.slice(4)
    const at = alias.indexOf('@', 1)
    const [real, range] = at < 0 ? [alias, ''] : [alias.slice(0, at), alias.slice(at + 1)]
    return PACKAGE_NAME.test(real) && isRegistrySpec(range) ? undefined : refused
  }
  return isRegistrySpec(spec) ? undefined : refused
}

interface LockEntry {
  version?: unknown
  resolved?: unknown
  link?: unknown
  inBundle?: unknown
  hasInstallScript?: unknown
}

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

function lockEntries(lock: unknown): [string, LockEntry][] | undefined {
  const packages = (lock as { packages?: unknown } | null)?.packages
  if (!packages || typeof packages !== 'object') return undefined
  return Object.entries(packages as Record<string, LockEntry>).filter(([key]) => key !== '')
}

/** The folder name a lock's key installs to (`node_modules/a/node_modules/@s/b` → `@s/b`). */
const folderName = (key: string) => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)

function fromRegistry(resolved: string, registries: readonly string[]): boolean {
  let url: URL
  try {
    url = new URL(resolved)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  return [NPM_REGISTRY, ...registries].some((registry) => {
    try {
      const base = new URL(registry.endsWith('/') ? registry : `${registry}/`)
      return url.href.startsWith(base.href)
    } catch {
      return false
    }
  })
}

/**
 * Why the lock npm resolved may not be installed: a package from git, a URL, a file or a link, anywhere in the
 * tree. A package bundled inside its parent's tarball comes with it; one with no `resolved` is fetched by version
 * from the configured registry (`omit-lockfile-registry-resolved`).
 */
export function lockProblem(lock: unknown, registries: readonly string[]): string | undefined {
  const entries = lockEntries(lock)
  if (!entries) return 'npm did not write a lock this Renshi can read: npm 7 or later is needed for an app’s packages.'
  for (const [key, entry] of entries) {
    const name = /(?:^|\/)node_modules\//.test(key) ? folderName(key) : key
    const from = typeof entry.resolved === 'string' ? entry.resolved : String(entry.version ?? key)
    const refused = `${name} would come from ${from}, not from the npm registry: an app's packages come only from the registry.`
    if (name === key || entry.link) return refused
    if (entry.inBundle) continue
    if (typeof entry.resolved === 'string' ? !fromRegistry(entry.resolved, registries) : !(typeof entry.version === 'string' && VERSION.test(entry.version)))
      return refused
  }
  return undefined
}

/** The packages in a lock with install scripts (npm's `hasInstallScript`: preinstall, install, postinstall or binding.gyp), by folder name. */
export function scriptedPackages(lock: unknown): string[] {
  const names = (lockEntries(lock) ?? []).filter(([, entry]) => entry.hasInstallScript === true).map(([key]) => folderName(key))
  return [...new Set(names)].sort()
}

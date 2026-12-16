import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { includedAppsDir } from '../electron'
import ignore from 'ignore'
import { APP_MANIFEST, appSlug, INCLUDED_PUBLISHER, LEGACY_APP_MANIFESTS, manifestField, USER_PUBLISHER, withManifestField } from '../../shared'
import { git } from '../../../../main/platform/git'
import { CURRENT_NAMES, LEGACY_NAMES } from '../../../../shared/core/legacy-names'
import { getSettings } from '../host'
import { manifestFile, readManifest } from '../build/compile'

/**
 * The folders apps are in. Shipped with Renshi: `resources/apps/vqa/<name>/`, read-only. The others are in
 * `~/renshi/apps/<publisher>/<name>/`: the user's own (`you`, each with its Git history), and installed versions of
 * shared ones (their repository's id as the publisher).
 */

/**
 * Where the user's apps are: `RENSHI_APPS_DIR` (or its name from before the rename) elsewhere, for tests and
 * development; else `~/renshi/apps`, or `~/<old name>/apps` while only that one exists (the launch did not move it:
 * main's `shell/legacy-folders.ts` `moveUserApps`, which leaves it where `~/renshi` is a git repository).
 */
export function resolveUserAppsDir(home: string, env: Record<string, string | undefined>): string {
  const override = env[`${CURRENT_NAMES.envPrefix}APPS_DIR`] || env[`${LEGACY_NAMES.envPrefix}APPS_DIR`]
  if (override) return override
  const current = join(home, CURRENT_NAMES.slug, 'apps')
  const legacy = join(home, LEGACY_NAMES.slug, 'apps')
  return !existsSync(current) && existsSync(legacy) ? legacy : current
}

export const userAppsDir = () => resolveUserAppsDir(homedir(), process.env)

export { includedAppsDir }

/** An app's folder from its id. */
export function appDir(appId: string): string {
  const [publisher, name, ...rest] = appId.split('/')
  if (!publisher || !name || rest.length || !/^\w[\w.-]*$/.test(publisher) || !/^\w[\w.-]*$/.test(name)) throw new Error(`Not an app id: "${appId}".`)
  return join(publisher === INCLUDED_PUBLISHER ? includedAppsDir() : userAppsDir(), publisher, name)
}

/** A free `you/<name>` for a new app. */
export function newUserAppId(name: string): string {
  const base = appSlug(name)
  const taken = (slug: string) => existsSync(join(userAppsDir(), USER_PUBLISHER, slug)) || getSettings().apps.some((a) => a.app === `${USER_PUBLISHER}/${slug}`)
  let slug = base
  for (let n = 2; taken(slug); n++) slug = `${base}-${n}`
  return `${USER_PUBLISHER}/${slug}`
}

export const copySources = (from: string, to: string) => cpSync(from, to, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git)$/.test(src) })

/**
 * Puts the files of an app's `version` (a folder and what was in it) into `kept`, an installation's copy of the last
 * version that opened, unless they are there already: `.version` in it names them. False when nothing was copied.
 */
export function keepVersion(from: string, kept: string, version: string): boolean {
  const marker = join(kept, '.version')
  if (existsSync(marker) && readFileSync(marker, 'utf8') === version) return false
  const copy = join(dirname(kept), `next-${basename(kept)}`)
  rmSync(copy, { recursive: true, force: true })
  copySources(from, copy)
  writeFileSync(join(copy, '.version'), version)
  rmSync(kept, { recursive: true, force: true })
  renameSync(copy, kept)
  return true
}

/** The version an update gets: the app's own when it is past the installed one, else the next patch. */
function nextVersion(own: string, installed: string | undefined): string {
  if (!installed || own.localeCompare(installed, 'en', { numeric: true }) > 0) return own
  return installed.replace(/\d+$/, (patch) => String(Number(patch) + 1))
}

/** An app's package.json, its manifest under `renshi` (a legacy `vqa` field moved there). */
const readPackage = (dir: string) => withManifestField(JSON.parse(readFileSync(join(dir, APP_MANIFEST), 'utf8')) as Record<string, unknown>)

/** An app's package.json, its manifest in `renshi` (which was a file of its own before). */
function packageOf(dir: string): Record<string, unknown> & { renshi: Record<string, unknown> } {
  const path = manifestFile(dir)
  if (!path) throw new Error('No package.json with a "renshi" field.')
  if (basename(path) === APP_MANIFEST) return readPackage(dir) as ReturnType<typeof packageOf>
  return { ...(existsSync(join(dir, APP_MANIFEST)) && readPackage(dir)), renshi: JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown> }
}

const packageText = (fields: Record<string, unknown>) => `${JSON.stringify(fields, null, 2)}\n`

/**
 * Copies an app's files into the folder of one of the user's own (everything but `.git`, so its history stays), with
 * its package.json carrying its id and version (a manifest file of its own, from before, moves into it). `system`:
 * whether the user allowed its preview's server.ts all of Node (`renshi.system` true or false, Renshi's to write: a
 * preview's own says nothing); left as it is when not given (a copy of an installed app). `copyOf`: the id of the app it
 * is the user's own copy of, kept with its author in `basedOn`.
 */
export function copyAppFiles(from: string, to: string, appId: string, { system, copyOf }: { system?: boolean; copyOf?: string } = {}) {
  const manifest = readManifest(from)
  const installed = manifestFile(to) && readManifest(to).version
  const pkg = packageOf(from)
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(to)) if (entry !== '.git') rmSync(join(to, entry), { recursive: true, force: true })
  copySources(from, to)
  for (const legacy of LEGACY_APP_MANIFESTS) rmSync(join(to, legacy), { force: true })
  // Its author is whoever shares it; the one of the app it is a copy of stays in `basedOn`, with what that one came from.
  const { name, version, author, basedOn, ...rest } = pkg
  const origin = copyOf ? { app: copyOf, ...(!!author && { author }), ...(!!basedOn && { basedOn }) } : basedOn
  const next = {
    name: name ?? appSlug(manifest.name),
    version: nextVersion(String(version ?? '1.0.0'), installed),
    private: true,
    ...rest,
    ...(!!origin && { basedOn: origin }),
    renshi: withSystem({ ...pkg.renshi, id: appId }, system, true)
  }
  writeFileSync(join(to, APP_MANIFEST), packageText(next))
}

/** The commit one of the user's own apps is at; undefined without its Git history. */
export const appCommit = (dir: string): Promise<string | undefined> =>
  existsSync(join(dir, '.git')) ? git(dir, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => undefined) : Promise.resolve(undefined)

/** Files changed by hand in one of the user's own apps: in its history, and for its sessions a change like any other. */
export async function commitHandEdits(dir: string) {
  if (!existsSync(join(dir, '.git'))) return
  const status = await git(dir, ['status', '--porcelain', '-uall']).catch(() => '')
  // What the system leaves (.DS_Store) is no edit.
  const edited = status.split('\n').some((line) => !/^(\.|$)/.test(line.split(/[\s/"]+/).filter(Boolean).at(-1) ?? ''))
  if (edited) await commitApp(dir, 'Changed by hand')
}

/** Records the app's files in its git repository (created the first time). Never fails the install. */
export async function commitApp(dir: string, message: string) {
  try {
    if (!existsSync(join(dir, '.git'))) await git(dir, ['init', '-q'])
    if (!existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), 'node_modules/\n')
    await git(dir, ['add', '-A'])
    if (!(await git(dir, ['status', '--porcelain']))) return
    // Without a git identity on this computer, commit as Renshi. Never signed, never through the user's hooks: the commit
    // is how another session knows the app changed.
    const named = await git(dir, ['config', 'user.email']).then(Boolean, () => false)
    await git(dir, [...(named ? [] : ['-c', 'user.name=Renshi', '-c', 'user.email=apps@renshi.invalid']), '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', message])
  } catch (err) {
    console.warn(`App repository ${dir}:`, err)
  }
}

// ---- published files ------------------------------------------------------------------------------

/** Never part of an app: dot files (.env, .npmrc, .git…), packages, databases, private keys, what the system leaves in folders. */
const PRIVATE =
  /^(\.(?!gitignore$).*|node_modules|.+\.env|credentials\.json|env\.(local|dev|development|test|staging|prod|production)|.*\.(sqlite3?|db3?)(-\w+|\.(bak|backup|old|orig|copy|\d+))?|.*\.(pem|key|p12|pfx)|id_(rsa|dsa|ecdsa|ed25519)|Thumbs\.db|desktop\.ini)$/i

const isPrivate = (path: string) => path.split('/').some((name) => PRIVATE.test(name) || (LEGACY_APP_MANIFESTS as readonly string[]).includes(name))

/** The license an app comes with, and whose it is: they go wherever its code goes (Apache-2.0, section 4). */
const LEGAL = /^(licen[sc]e|notice|copying)(\.(md|txt))?$/i

/** Which files go to an app's repository, given its .gitignore files (path and text). Its migrations and its license always do. */
export function publishable(ignores: Iterable<[string, Buffer]>): (path: string) => boolean {
  const all = [...ignores]
    .filter(([path]) => /(^|\/)\.gitignore$/.test(path))
    .map(([path, text]) => ({ folder: path.slice(0, -'.gitignore'.length), rules: ignore().add(String(text)) }))
  return (path) =>
    !isPrivate(path) &&
    (path === APP_MANIFEST || LEGAL.test(path) || path.startsWith('drizzle/') || !all.some(({ folder, rules }) => path.startsWith(folder) && rules.ignores(path.slice(folder.length))))
}

/** An app's files as they are published, by path ("drizzle/…/migration.sql"), without what its .gitignore leaves out; its package.json without what is this computer's (and named `name` when given). */
/**
 * A manifest with `system` as Renshi says, or as it is when it says nothing. `installed`: an app's own folder, where
 * `false` stays (installed from a preview the user did not allow); what goes out never says `false`.
 */
function withSystem(manifest: Record<string, unknown>, system: boolean | undefined, installed = false): Record<string, unknown> {
  const { system: was, ...rest } = manifest
  const said = system ?? (typeof was === 'boolean' ? was : undefined)
  return said === true || (said === false && installed) ? { ...rest, system: said } : rest
}

/** `system`: as `copyAppFiles`' (a preview published: whether the user allowed it); `false` is never published. */
export function publishedFiles(
  dir: string,
  { version, author, name, system }: { version?: string; author?: string; name?: string; system?: boolean } = {}
): Map<string, Buffer> {
  const found: string[] = []
  const walk = (prefix: string) => {
    for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`
      if (isPrivate(entry.name)) continue
      if (entry.isDirectory()) walk(`${path}/`)
      // A link could lead anywhere on this computer.
      else if (entry.isFile()) found.push(path)
    }
  }
  walk('')
  const read = (path: string): [string, Buffer] => [path, readFileSync(join(dir, path))]
  const isPublished = publishable(found.filter((path) => path.endsWith('.gitignore')).map(read))
  const files = new Map(found.filter(isPublished).sort().map(read))
  const { renshi, author: own, ...pkg } = packageOf(dir)
  const { id: _id, ...manifest } = renshi
  const renshiField = withSystem({ ...manifest, ...(name && { name }) }, system)
  files.set(APP_MANIFEST, Buffer.from(packageText({ ...pkg, ...(version && { version }), ...((own ?? author) && { author: own ?? author }), renshi: renshiField })))
  return files
}

/** Whether two apps' files are the same, whatever their versions, whose they are and what the user allowed their server.ts. */
export function sameFiles(a: Map<string, Buffer>, b: Map<string, Buffer>): boolean {
  const comparable = (files: Map<string, Buffer>) => {
    const parsed = JSON.parse(String(files.get(APP_MANIFEST) ?? '{}')) as Record<string, unknown>
    const { version: _v, author: _a, basedOn: _b, private: _p, name: _n, renshi: _renshi, vqa: _vqa, ...pkg } = parsed
    const { id: _id, system: _system, ...manifest } = manifestField(parsed) ?? {}
    // Dot files are not the app's: Renshi writes a .gitignore, a repository may hold others.
    return new Map([...files, [APP_MANIFEST, Buffer.from(JSON.stringify({ pkg, manifest }))]].filter(([path]) => !/(^|\/)\./.test(path as string)) as [string, Buffer][])
  }
  const [x, y] = [comparable(a), comparable(b)]
  return x.size === y.size && [...x].every(([path, content]) => y.get(path)?.equals(content))
}

export function writeFiles(files: Map<string, Buffer>, to: string) {
  for (const [path, content] of files) {
    const target = join(to, ...path.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

// ---- replacing an installed version ---------------------------------------------------------------

const stagingDir = () => join(userAppsDir(), '.staging')

/** A shared app's version, next to the installed one; `package.json` says which app and version it is. */
export function stageApp(appId: string, files: Map<string, Buffer>, version: string, author: string | undefined): string {
  const dir = join(stagingDir(), randomUUID())
  writeFiles(files, dir)
  const pkg = readPackage(dir)
  writeFileSync(join(dir, APP_MANIFEST), packageText({ ...pkg, version, ...(author && { author }), renshi: { ...(pkg.renshi as object), id: appId } }))
  return dir
}

const asidePath = (appId: string) => join(stagingDir(), `before-${appId.replace('/', '~')}`)

/** The staged files become the app's, in two renames; `recoverApps` finishes or undoes them after a crash between the two. */
export function swapApp(appId: string, staged: string) {
  const dir = appDir(appId)
  const aside = asidePath(appId)
  mkdirSync(dirname(dir), { recursive: true })
  if (existsSync(dir)) {
    rmSync(aside, { recursive: true, force: true })
    renameSync(dir, aside)
  }
  try {
    renameSync(staged, dir)
  } catch (err) {
    if (existsSync(aside)) renameSync(aside, dir)
    throw err
  }
  rmSync(aside, { recursive: true, force: true })
}

// ---- a shared app downloaded for its first Install ------------------------------------------------

/** Downloads waiting on the install dialog, by token: they become the app's only when an installation is made. */
const downloads = new Map<string, { appId: string; dir: string }>()

/** A shared app's files, staged for its first Install; the token names them to the key check and the installation. */
export function stageDownload(appId: string, files: Map<string, Buffer>, version: string, author: string | undefined): string {
  const dir = stageApp(appId, files, version, author)
  const token = basename(dir)
  downloads.set(token, { appId, dir })
  return token
}

/** Where a download waits; throws for a token that is not this app's (or no longer waits). */
export function downloadDir(appId: string, token: string): string {
  const found = downloads.get(token)
  if (!found || found.appId !== appId) throw new Error('The download is gone: press Install again.')
  return found.dir
}

/** The installation is being made: the download becomes the app's folder. */
export function promoteDownload(appId: string, token: string) {
  swapApp(appId, downloadDir(appId, token))
  downloads.delete(token)
}

/** The dialog closed without installing (or the key was refused and it closed): nothing of it stays. */
export function discardDownload(token: string) {
  const found = downloads.get(token)
  if (!found) return
  downloads.delete(token)
  rmSync(found.dir, { recursive: true, force: true })
}

/** At launch, before any app runs: an update or a swap a quit cut short is finished or undone, a download left over goes. */
export function recoverApps() {
  if (!existsSync(stagingDir())) return
  for (const entry of readdirSync(stagingDir())) {
    const appId = /^before-(.+)~(.+)$/.exec(entry)
    const dir = appId && appDir(`${appId[1]}/${appId[2]}`)
    if (dir && !existsSync(dir)) renameSync(join(stagingDir(), entry), dir)
    else rmSync(join(stagingDir(), entry), { recursive: true, force: true })
  }
}

/** A folder Renshi no longer uses, its Git history with it, kept in `.archive/` rather than deleted. */
export function archiveApp(appId: string) {
  const archive = join(userAppsDir(), '.archive')
  mkdirSync(archive, { recursive: true })
  renameSync(appDir(appId), join(archive, `${appId.split('/')[1]}-${new Date().toISOString().replace(/[:.]/g, '-')}`))
}

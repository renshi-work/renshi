import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { rolldown, type Plugin, type RolldownLog } from 'rolldown'
import { compile as compileTailwind } from 'tailwindcss'
import themeCss from '@renshi/design/theme.css?raw'
import { DEFAULT_SDK_RANGE, HOST_MODULES, hostModuleId, rangeMajor, SDK_VERSION, sdkRangeAccepts } from '@renshi/app-sdk'
import { APP_ENTRIES, APP_MANIFEST, APP_SCHEMA_ENTRIES, APP_SERVER_ENTRIES, isOwnServer, LEGACY_APP_MANIFESTS, manifestField, runningServers, type AppBuild, type AppManifest } from '../../shared'
import { MCP_EXPORT } from '../server/remote'
import { checkManifest, strictManifest, type CheckedManifest } from './manifest'
import { remember } from './cache'
import { appPackages, type AppPackages } from './packages'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * Turns an app's folder into something Renshi can run, with Rolldown (Vite's bundler) inside Renshi:
 * TypeScript, JSX, the app's own files and the npm packages its package.json lists (see
 * packages.ts), bundled into one module. What Renshi provides (react, @renshi/ui, @renshi/app,
 * lucide-react: `HOST_MODULES` of @renshi/app-sdk) stays outside and comes from the renderer's `require`.
 * A server.ts is bundled for Node apart and runs in main (server.ts there).
 *
 * Tailwind generates CSS at build time, so a class Renshi itself never uses has none: the app's
 * class names are built here with Renshi's own theme (@renshi/design's theme.css), and the
 * renderer adds that CSS (and the CSS files the app imports) while the app shows.
 *
 * A build is kept while the app's files stay the same (`appFingerprint`): mounting a page, check_app and the key
 * checks reuse it instead of running Rolldown and Tailwind again.
 */

const SOURCE = /\.(tsx?|jsx?|json|css|sql)$/
/** What a build reads: the sources and the icon. */
const READ = /\.(tsx?|jsx?|json|css|sql|svg|png|jpe?g|webp)$/
const MAX_FILES = 300
const SKIPPED = new Set(['node_modules', '.git'])

/** Whether `path` is `root` or inside it (not a sibling sharing its name's start, `../linear2`, nor another drive). */
function within(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** A path with its links followed; undefined when it leads nowhere. */
function realTarget(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/** Why a build refuses a file: what an app reads must really be in its folder or its packages (N1). */
const outsideError = (file: string) => new Error(`${file} is outside the app's folder: an app imports only its own files and its packages.`)

/** A link leading out of the folder is refused (a build would read through it); other links are left out, as before. */
function filesOf(dir: string, pattern: RegExp, max: number, what: string): string[] {
  const out: string[] = []
  const root = realpathSync(dir)
  const walk = (abs: string) => {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || SKIPPED.has(entry.name)) continue
      const path = join(abs, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile() && pattern.test(entry.name)) out.push(path)
      else if (entry.isSymbolicLink() && !within(root, realTarget(path) ?? root)) throw outsideError(relative(dir, path))
      if (out.length > max) throw new Error(`More than ${max} ${what} in the app's folder.`)
    }
  }
  walk(dir)
  return out
}

const sourceFiles = (dir: string) => filesOf(dir, SOURCE, MAX_FILES, 'source files')

/**
 * What an app's build depends on in its folder, as one hash: each file's path, size and time (so an edit, a new file and
 * a deleted one all change it) and the SDK. The theme and the bundler cannot change while Renshi runs.
 */
export function appFingerprint(dir: string): string {
  const hash = createHash('sha256').update(SDK_VERSION)
  for (const file of filesOf(dir, READ, MAX_FILES * 4, 'source files and pictures').sort()) {
    const { size, mtimeMs } = statSync(file)
    hash.update(`\0${relative(dir, file)}\0${size}\0${mtimeMs}`)
  }
  return hash.digest('hex').slice(0, 32)
}

/** The latest builds, by folder and fingerprint (`cache.ts`). */
const builds = new Map<string, Promise<AppBuildResult>>()
const servers = new Map<string, Promise<AppServerBuild | undefined>>()

/** A folder's key in the caches; undefined when it cannot be read (the build then says why). */
export function buildKey(dir: string): string | undefined {
  try {
    return `${dir}\0${appFingerprint(dir)}`
  } catch {
    return undefined
  }
}

/** The file holding an app's manifest: its package.json (with a `renshi` field, or a legacy `vqa` one), or the file of its own it had before; undefined when it has none. */
export function manifestFile(dir: string): string | undefined {
  const pkg = join(dir, APP_MANIFEST)
  if (existsSync(pkg) && /"(?:renshi|vqa)"\s*:/.test(readFileSync(pkg, 'utf8'))) return pkg
  return LEGACY_APP_MANIFESTS.map((name) => join(dir, name)).find((path) => existsSync(path))
}

/** An app's manifest with what is wrong in it (`manifest.ts`): lenient, for listing and holders. */
export function checkedManifest(dir: string): CheckedManifest {
  const path = manifestFile(dir)
  if (!path) throw new Error(`No ${APP_MANIFEST} with a "renshi" field in the app's folder.`)
  let file: Record<string, unknown>
  try {
    file = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new Error(`${basename(path)} is not valid JSON: ${errorMessage(err)}`, { cause: err })
  }
  return basename(path) === APP_MANIFEST ? checkManifest({ ...file, ...manifestField(file) }) : checkManifest(file, basename(path))
}

export const readManifest = (dir: string): AppManifest => checkedManifest(dir).manifest

/** The manifest of an app about to be built, installed or updated: throws while it has problems. */
export const readStrictManifest = (dir: string): AppManifest => strictManifest(checkedManifest(dir))

/** A package.json's text, for an app whose files are not on disk; undefined when it is no app's. */
export function parseManifest(text: string): AppManifest | undefined {
  try {
    const file = JSON.parse(text) as Record<string, unknown>
    const field = manifestField(file)
    return field ? checkManifest({ ...file, ...field }).manifest : undefined
  } catch {
    return undefined
  }
}

const ICON_TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }

/** The manifest's icon file as a data URL; undefined when it names none or it cannot be read. Real paths: a link leading out is not read. */
export function iconData(dir: string, icon: string | undefined): string | undefined {
  if (!icon) return undefined
  const root = realTarget(dir)
  const path = realTarget(resolve(dir, icon))
  if (!root || !path || !within(root, path)) return undefined
  return statSync(path).isFile() ? iconUrl(icon, readFileSync(path)) : undefined
}

export function iconUrl(name: string, content: Buffer): string | undefined {
  const type = ICON_TYPES[extname(name).toLowerCase()]
  return type && `data:${type};base64,${content.toString('base64')}`
}

/** server.ts bundled for Node (CommonJS), with where its packages are. */
export interface AppServerBuild {
  code: string
  packages?: AppPackages
  dir: string
}

export interface AppBuildResult {
  build: AppBuild
  server?: AppServerBuild
}

const HOST = new Set<string>(HOST_MODULES)

/**
 * What a bundle reads must really be in the app's folder or its packages' (N1): an absolute import, a `?.css` id or a
 * link inside the folder leading out would otherwise put any file's text into the page's bundle or server.ts's code.
 * Every module Rolldown reads from disk passes the plugins' `load` first (an entry, JSON and CSS too), so the check is
 * there, on real paths. Rolldown's own modules (`\0…`) are not files.
 */
function appBoundary(dir: string, packages: AppPackages | undefined): Plugin {
  const roots = [realpathSync(dir), ...(packages ? [realpathSync(dirname(packages.modules))] : [])]
  return {
    name: 'renshi-app-boundary',
    load(id) {
      const file = id.replace(/\?.*$/, '')
      if (id.startsWith('\0') || !isAbsolute(file)) return null
      const real = realpathSync(file)
      if (!roots.some((root) => within(root, real))) throw outsideError(file)
      return null
    }
  }
}

/** CSS files the app imports: their text goes with the app's Tailwind CSS, the import itself to nothing. */
function collectCss(out: string[]): Plugin {
  return {
    name: 'renshi-app-css',
    load(id) {
      if (!/\.css($|\?)/.test(id)) return null
      out.push(readFileSync(id.replace(/\?.*$/, ''), 'utf8'))
      return { code: 'export {}', moduleType: 'js' }
    }
  }
}

/** Rolldown's errors and the warnings that mean the app would break at run time, as one readable message. */
function buildError(err: unknown, logs: RolldownLog[]): Error {
  const lines = [err === undefined ? '' : errorMessage(err), ...logs.map((l) => l.message)]
  if (logs.some((l) => l.code === 'UNRESOLVED_IMPORT')) lines.push("A package Renshi does not provide: add it to the app's package.json (dependencies).")
  // Rolldown colours its messages for a terminal, and adds a plugin's stack (Renshi's own code) to its error.
  // eslint-disable-next-line no-control-regex
  return new Error(lines.filter(Boolean).join('\n').replace(/\u001b\[[0-9;]*m/g, '').replace(/\n {4}at .*/g, ''), { cause: err })
}

/** The entry of an app's program when it has its own servers: a module made here, not a file (`serverProgram`). */
const PROGRAM = '\0renshi-program'

/** `entry` given as code: what Rolldown reads for `PROGRAM`. */
function programEntry(code: string): Plugin {
  return {
    name: 'renshi-program',
    resolveId: (id) => (id === PROGRAM ? PROGRAM : null),
    load: (id) => (id === PROGRAM ? code : null)
  }
}

/**
 * What an app's program for Node is made of: its server.ts, and the modules of its own servers (`renshi.mcp.<name>.tools`),
 * bundled together so both share their state (a run the agent starts is the one the page shows). Undefined without either.
 * The modules come under `MCP_EXPORT`, by server, for the child to list their tools.
 */
export function serverProgram(dir: string, manifest: Pick<AppManifest, 'mcp'>): { entry: string; code?: string } | undefined {
  const server = APP_SERVER_ENTRIES.find((e) => existsSync(join(dir, e)))
  const own = runningServers(manifest).flatMap(({ name, def }) => (isOwnServer(def) ? [{ name, file: def.tools }] : []))
  if (!own.length) return server ? { entry: server } : undefined
  const lines = server ? [`export * from ${JSON.stringify(join(dir, server))}`] : []
  own.forEach(({ name, file }, i) => {
    if (!existsSync(join(dir, file))) throw new Error(`mcp.${name}: ${file} is not in the app's folder.`)
    lines.push(`import * as server${i} from ${JSON.stringify(join(dir, file))}`)
  })
  lines.push(`export const ${MCP_EXPORT} = { ${own.map(({ name }, i) => `${JSON.stringify(name)}: server${i}`).join(', ')} }`)
  return { entry: PROGRAM, code: lines.join('\n') }
}

async function bundle(dir: string, entry: string, target: 'browser' | 'node', packages: AppPackages | undefined, css: string[], code?: string): Promise<string> {
  const logs: RolldownLog[] = []
  const build = await rolldown({
    input: code === undefined ? join(dir, entry) : entry,
    cwd: dir,
    platform: target,
    // Node: every package is left to Node's require (from the app's packages), so native ones and dynamic requires work.
    external: target === 'browser' ? (id) => HOST.has(hostModuleId(id)) : (id) => !id.startsWith('.') && !isAbsolute(id) && !id.startsWith('\0'),
    resolve: { modules: ['node_modules', ...(packages ? [packages.modules] : [])] },
    transform: {
      jsx: 'react-jsx',
      define: target === 'browser' ? { 'process.env.NODE_ENV': '"production"', global: 'globalThis' } : {}
    },
    plugins: [appBoundary(dir, packages), ...(target === 'browser' ? [collectCss(css)] : []), ...(code === undefined ? [] : [programEntry(code)])],
    onLog: (level, log) => {
      if (level === 'warn' && (log.code === 'UNRESOLVED_IMPORT' || log.code === 'MISSING_EXPORT')) logs.push(log)
    }
  }).catch((err: unknown) => {
    throw buildError(err, logs)
  })
  try {
    // Rolldown reads the modules here, so a plugin's refusal comes from this call.
    const { output } = await build.generate({ format: 'cjs', exports: 'named' }).catch((err: unknown) => {
      throw buildError(err, logs)
    })
    if (logs.length) throw buildError(undefined, logs)
    return output[0].code
  } finally {
    await build.close()
  }
}

/** An app's schema.ts (its Drizzle tables) as CommonJS; undefined when it has none. */
export async function bundleSchema(dir: string): Promise<string | undefined> {
  const entry = APP_SCHEMA_ENTRIES.find((e) => existsSync(join(dir, e)))
  return entry && bundle(dir, entry, 'node', undefined, [])
}

/** Why this Renshi cannot run an app made for the SDK range it names (`renshi.sdk`), in words; undefined when it can. */
export function sdkMismatch(range: string = DEFAULT_SDK_RANGE): string | undefined {
  const accepts = sdkRangeAccepts(range)
  if (accepts) return undefined
  if (accepts === undefined) return `This app's package.json asks for SDK "${range}", which Renshi cannot read: write a range such as ^1 in "renshi": { "sdk": … }.`
  const major = rangeMajor(range)
  const current = Number(SDK_VERSION.split('.')[0])
  return major !== undefined && major < current
    ? `This app was made for an older Renshi (SDK ${range}); this Renshi has SDK ${SDK_VERSION}. The app needs an update to run here.`
    : `This app needs a newer Renshi (SDK ${range}); this Renshi has SDK ${SDK_VERSION}. Update Renshi to run it.`
}

/** An app's pages and server.ts, built once while its files stay the same. Callers never change what it returns. */
export function buildApp(dir: string): Promise<AppBuildResult> {
  const key = buildKey(dir)
  return key ? remember(builds, key, () => compile(dir), (result) => !result.build.error) : compile(dir)
}

/**
 * Only an app's server.ts (a key's check needs nothing else): no page bundle, no Tailwind; the full build's when there is
 * one for the same files. Undefined when it has none; throws when it does not compile.
 */
export async function buildServer(dir: string): Promise<AppServerBuild | undefined> {
  const key = buildKey(dir)
  const full = key && builds.get(key)
  if (full) {
    const { build, server } = await full
    if (!build.error) return server
  }
  const make = async () => {
    const program = serverProgram(dir, readManifest(dir))
    if (!program) return undefined
    const packages = await appPackages(dir)
    return { code: await bundle(dir, program.entry, 'node', packages, [], program.code), packages, dir }
  }
  return key ? remember(servers, key, make) : make()
}

async function compile(dir: string): Promise<AppBuildResult> {
  let manifest: AppManifest = { name: 'Untitled app' }
  try {
    const checked = checkedManifest(dir)
    manifest = checked.manifest
    strictManifest(checked)
    const mismatch = sdkMismatch(manifest.sdk)
    if (mismatch) throw new Error(mismatch)
    const entry = APP_ENTRIES.find((e) => existsSync(join(dir, e)))
    if (!entry) throw new Error(`No ${APP_ENTRIES[0]} at the top of the app's folder: it exports the app's routes.`)
    const packages = await appPackages(dir)
    const css: string[] = []
    const program = serverProgram(dir, manifest)
    const [code, server] = await Promise.all([
      bundle(dir, entry, 'browser', packages, css),
      program ? bundle(dir, program.entry, 'node', packages, [], program.code) : undefined
    ])
    // One ES module the renderer imports from a blob URL; its default export takes the host's require.
    const wrapped = `export default function load(require) {\n  const module = { exports: {} };\n  (function (module, exports, require) {\n${code}\n  })(module, module.exports, require);\n  return module.exports;\n}\n`
    const sources = sourceFiles(dir)
      .filter((f) => !/\.(css|sql)$|[\\/]drizzle[\\/]/.test(f) && !APP_SERVER_ENTRIES.some((e) => f === join(dir, e)))
      .map((f) => readFileSync(f, 'utf8'))
    return {
      build: {
        name: manifest.name,
        ...(manifest.description && { description: manifest.description }),
        ...(manifest.session && { session: true }),
        ...(iconData(dir, manifest.icon) && { icon: iconData(dir, manifest.icon) }),
        ...(manifest.fields?.length && { fields: manifest.fields }),
        bundle: wrapped, css: [...css, await appCss(sources)].join('\n'), ...(server && { server: true }) },
      ...(server && { server: { code: server, packages, dir } })
    }
  } catch (err) {
    return { build: { name: manifest.name, error: errorMessage(err) } }
  }
}

// ---- Tailwind ---------------------------------------------------------------------------------

const load = createRequire(import.meta.url)
let compiler: ReturnType<typeof compileTailwind> | null = null

/** The parts of the theme that define utilities: custom variants, the theme, @utility rules. */
function themeOnly(source: string): string {
  // Comments first: one that mentions a rule ("@custom-variant, @theme…") would be read as that rule.
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const kept: string[] = []
  let i = 0
  while (i < css.length) {
    const at = css.indexOf('@', i)
    if (at < 0) break
    // Only top-level statements: skip anything inside braces we are not keeping.
    const head = css.slice(at, css.indexOf('\n', at) < 0 ? undefined : css.indexOf('\n', at))
    const name = /^@([\w-]+)/.exec(head)?.[1]
    const semi = css.indexOf(';', at)
    const brace = css.indexOf('{', at)
    if (brace < 0 || (semi >= 0 && semi < brace)) {
      if (name === 'custom-variant') kept.push(css.slice(at, semi + 1))
      i = semi < 0 ? css.length : semi + 1
      continue
    }
    let depth = 0
    let end = brace
    for (; end < css.length; end++) {
      if (css[end] === '{') depth++
      else if (css[end] === '}' && --depth === 0) break
    }
    if (name === 'theme' || name === 'utility' || name === 'custom-variant') kept.push(css.slice(at, end + 1))
    i = end + 1
  }
  return kept.join('\n')
}

function tailwind() {
  compiler ??= compileTailwind(
    ['@layer theme, base, components, utilities;', '@import "tailwindcss/theme.css" layer(theme);', '@import "tailwindcss/utilities.css" layer(utilities);', themeOnly(themeCss)].join('\n'),
    {
      base: import.meta.dirname,
      loadStylesheet: async (id, base) => {
        const path = id.startsWith('tailwindcss/') ? join(dirname(load.resolve('tailwindcss/package.json')), id.slice('tailwindcss/'.length)) : join(base, id)
        return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
      }
    }
  )
  compiler.catch(() => (compiler = null))
  return compiler
}

/** Everything in the sources that could be a class name; Tailwind ignores what is not one. */
function candidates(sources: string[]): string[] {
  const out = new Set<string>()
  // The second split keeps classes that hold a function whole: `grid-cols-[6rem_minmax(0,1fr)]`.
  for (const code of sources)
    for (const split of [/[\s"'`{}();,<>]+/, /[\s"'`]+/]) for (const token of code.split(split)) if (token && token.length < 120) out.add(token)
  return [...out]
}

async function appCss(sources: string[]): Promise<string> {
  try {
    return (await tailwind()).build(candidates(sources))
  } catch (err) {
    console.warn('App CSS:', err)
    return ''
  }
}

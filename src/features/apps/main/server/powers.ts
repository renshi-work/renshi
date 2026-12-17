import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { localPrograms, type AppManifest } from '../../shared'
import { packagesRecord, savePackagesUses } from '../build/packages'
import type { ServerTier } from './remote'

/**
 * What an app's server code may need beyond its own folders (F14): the builtins and kinds of code it and its installed
 * packages name, as quoted module names or tell-tales. Honest code names a builtin to use it, so a scan that grants
 * too much never breaks an app; what it misses is code that hides what it does (`getBuiltinModule('child_' + …)`),
 * which its tier then refuses. The tier follows (`serverTier`): nothing named runs `confined`, files `files`, the rest
 * `system`, as every app ran before.
 */
export type Power =
  /** `child_process`, `cluster`. */
  | 'commands'
  /** `worker_threads`. */
  | 'workers'
  /** A `.node` file or `binding.gyp` in its packages, `bindings` / `node-gyp-build`, `process.dlopen` / `process.binding`. */
  | 'addons'
  | 'wasi'
  /** `inspector` (a session on itself). */
  | 'inspector'
  /** `fs`, `fs/promises`, `node:sqlite` (it opens any file), `process.loadEnvFile`. */
  | 'files'
  /** The app's own server.ts reads `process.env` (beyond `NODE_ENV`): it gets main's variables, as before. */
  | 'env'
  /** A package with an install script (`.powers.json`'s `scripts`). */
  | 'scripts'
  /** The app runs a program on this computer: an npm package among its MCP servers. Beside server.ts, whose tier it leaves as it is. */
  | 'programs'

const BEYOND_FILES: readonly Power[] = ['commands', 'workers', 'addons', 'wasi', 'inspector', 'scripts']

const MODULES: Record<string, Power> = {
  child_process: 'commands',
  cluster: 'commands',
  worker_threads: 'workers',
  wasi: 'wasi',
  inspector: 'inspector',
  'inspector/promises': 'inspector',
  fs: 'files',
  'fs/promises': 'files',
  bindings: 'addons',
  'node-gyp-build': 'addons'
}
/** A builtin's name as code writes it: quoted, `node:` or not (`sqlite` only exists with it). */
const QUOTED = /(['"`])(?:node:)?(child_process|cluster|worker_threads|wasi|inspector(?:\/promises)?|fs(?:\/promises)?|bindings|node-gyp-build)\1|(['"`])node:sqlite\3/g
const TELLTALES: [RegExp, Power][] = [
  [/\bprocess\s*\.\s*(?:dlopen|binding|_linkedBinding)\b/, 'addons'],
  [/\bprocess\s*\.\s*loadEnvFile\b/, 'files']
]
/** `process.env` read for anything but `NODE_ENV` (which bundles and packages read everywhere). */
const ENV = /\bprocess\s*\.\s*env\b(?!\s*\.\s*NODE_ENV\b)|\bprocess\s*\[\s*['"`]env['"`]\s*\]/

/** What a piece of code names (pure). `own`: it is the app's own server.ts, whose `process.env` counts. */
export function codeUses(code: string, own = false): Power[] {
  const found = new Set<Power>()
  for (const match of code.matchAll(QUOTED)) found.add(match[2] ? MODULES[match[2]] : 'files')
  for (const [pattern, power] of TELLTALES) if (pattern.test(code)) found.add(power)
  if (own && ENV.test(code)) found.add('env')
  return sorted(found)
}

const sorted = (powers: Iterable<Power>): Power[] => [...new Set(powers)].sort()

const CODE = /\.(?:c|m)?js$/i
/** Larger files are data, not code a package runs. */
const CODE_MAX = 16 * 1024 * 1024

/** What every installed package names (`node_modules` of the packages folder `root`), links not followed. */
export function scanPackages(root: string): Power[] {
  const found = new Set<Power>()
  const stack = [join(root, 'node_modules')]
  while (stack.length) {
    const dir = stack.pop()!
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) stack.push(path)
      else if (!entry.isFile()) continue
      else if (/\.node$/i.test(entry.name) || entry.name === 'binding.gyp') found.add('addons')
      else if (CODE.test(entry.name)) {
        let text: string
        try {
          text = readFileSync(path, 'utf8')
        } catch {
          continue
        }
        if (text.length <= CODE_MAX) for (const power of codeUses(text)) found.add(power)
      }
    }
  }
  return sorted(found)
}

/** Packages folders scanned in this run (their `.powers.json` keeps it across runs). */
const scanned = new Map<string, Power[]>()

/**
 * What an app's packages need, scanned once per packages folder (one per list of dependencies: its hash) and kept in its
 * `.powers.json`; their install scripts count.
 */
export function packagesUse(root: string): Power[] {
  const known = scanned.get(root)
  if (known) return known
  if (!existsSync(join(root, '.powers.json'))) return []
  const record = packagesRecord(root)
  let uses = record.uses
  if (!uses) {
    uses = scanPackages(root)
    savePackagesUses(root, uses)
  }
  const all = sorted([...(uses as Power[]), ...(record.scripts.length ? (['scripts'] as const) : [])])
  scanned.set(root, all)
  return all
}

/**
 * What an app needs: its bundled server.ts ('' without one) and, when it has packages, theirs (`AppPackages.manifest`'s
 * folder); with its manifest, the programs it runs too.
 */
export function appUses(serverCode: string, packagesRoot?: string, manifest?: Pick<AppManifest, 'mcp'>): Power[] {
  return sorted([...codeUses(serverCode, true), ...(packagesRoot ? packagesUse(packagesRoot) : []), ...(localPrograms(manifest).length ? (['programs'] as const) : [])])
}

/**
 * The tier its powers need: `confined` with none, `files` when they stop at files (and the environment), `system`
 * beyond, or when Renshi was told so (`system`: an installed app's `renshi.system`, written by Renshi from the user's Allow).
 */
export function serverTier(uses: readonly Power[], system = false): ServerTier {
  if (system || uses.some((power) => BEYOND_FILES.includes(power))) return 'system'
  return uses.includes('files') ? 'files' : 'confined'
}

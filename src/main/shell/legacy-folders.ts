import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readlinkSync, renameSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { CURRENT_NAMES, LEGACY_NAMES } from '../../shared/core/legacy-names'
import { isWindows } from '../platform'

/**
 * The moves that let an install of an earlier version open in Renshi with its data, run before `app` is ready
 * (`app-identity.ts`, imported first in index.ts). Plain Node, no Electron, so they are tested over temporary
 * folders. Each one is a no-op once done, never overwrites or deletes the user's data, and on an error logs and leaves
 * things as they are.
 */

type Log = (message: string, error?: unknown) => void
const defaultLog: Log = (message, error) => console.error(message, error ?? '')

/** Settings, projects or sessions: what a launch of the app leaves behind. */
export function hasAppData(dir: string): boolean {
  if (existsSync(join(dir, 'settings.json')) || existsSync(join(dir, 'projects.json'))) return true
  try {
    return readdirSync(join(dir, 'sessions')).length > 0
  } catch {
    return false
  }
}

/** Whether a process is running (a signal 0 reaches it, or would were it ours). */
const processAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES'])

/** Every process's command line (`ps`), for `dataFolderInUse` off Windows; empty when it cannot be read. */
function commandLines(): string[] {
  try {
    return execFileSync('/bin/ps', ['-axww', '-o', 'args='], { encoding: 'utf8', timeout: 5_000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n')
  } catch {
    return []
  }
}

/**
 * Whether the app that uses the data folder `dir` is still open. Windows: Chromium's `lockfile`, held open with no
 * sharing while the app runs, so opening it is refused. macOS and Linux: Chromium's `SingletonLock`, a link to
 * `<host>-<pid>` whose pid is alive on this host (only made where the app asked for a single instance: not on macOS),
 * or a process started with `--user-data-dir=<dir>` (the app's GPU and network helpers, for as long as it runs).
 */
export function dataFolderInUse(
  dir: string,
  options: { windows?: boolean; host?: string; alive?: (pid: number) => boolean; processes?: () => string[] } = {}
): boolean {
  const { windows = isWindows, host = hostname(), alive = processAlive, processes = commandLines } = options
  if (windows) {
    try {
      closeSync(openSync(join(dir, 'lockfile'), 'r+'))
      return false
    } catch (error) {
      return LOCKED.has((error as NodeJS.ErrnoException).code ?? '')
    }
  }
  try {
    const match = /^(.*)-(\d+)$/.exec(readlinkSync(join(dir, 'SingletonLock')))
    if (match && match[1] === host && alive(Number(match[2]))) return true
  } catch {
    // No lock: the app never asked for one, or is closed.
  }
  const flag = `--user-data-dir=${dir}`
  return processes().some((line) => {
    const at = line.indexOf(flag)
    // The next switch or the end: a folder whose name only starts the same (`vQA Backup`) is another one.
    return at >= 0 && /^( --|\s*$)/.test(line.slice(at + flag.length))
  })
}

/** What `moveDataFolder` did: moved this folder, or left it because the earlier app still has it open. */
export type DataFolderMove = { moved: string } | { inUse: string } | undefined

/**
 * Moves the most recent earlier data folder holding app data (`LEGACY_NAMES.dataFolders`) to `current`, while
 * `current` holds none. Only into the default folder (`isDefault`: never one given with --user-data-dir). Electron
 * creates `current` (empty) before any of our code runs, so "already there" means nothing: what counts is whether
 * it holds app data yet. Chromium's `Local State` (on Windows it holds the key safeStorage and the cookies are
 * encrypted with, protected by the user's account, not the app's name) moves with the rest.
 *
 * Never while the earlier app is open (`dataFolderInUse`; on Windows also a rename refused on its locked files): on
 * macOS and Linux the folder would move under it and both apps would share one Chromium profile; on Windows Renshi
 * would start empty and, once it saved settings, never move the data. The launch is then stopped (`runLegacyMoves`).
 */
export function moveDataFolder(options: {
  appData: string
  current: string
  isDefault: boolean
  legacyNames?: readonly string[]
  log?: Log
  inUse?: (dir: string) => boolean
  windows?: boolean
}): DataFolderMove {
  const { appData, current, isDefault, legacyNames = LEGACY_NAMES.dataFolders, log = defaultLog, inUse = dataFolderInUse, windows = isWindows } = options
  if (!isDefault || hasAppData(current)) return undefined
  const legacy = legacyNames.map((name) => join(appData, name)).find((dir) => dir !== current && hasAppData(dir))
  if (!legacy) return undefined
  if (inUse(legacy)) return { inUse: legacy }
  try {
    // Nothing of ours in it: at most Chromium's caches from launches that skipped this.
    rmSync(current, { recursive: true, force: true })
  } catch (error) {
    log(`Could not clear ${current}:`, error)
    return undefined
  }
  try {
    renameSync(legacy, current)
    return { moved: legacy }
  } catch (error) {
    log(`Could not move ${legacy} to ${current}:`, error)
    // Windows refuses to rename a folder while a file in it is open: the earlier app still runs.
    return windows && LOCKED.has((error as NodeJS.ErrnoException).code ?? '') ? { inUse: legacy } : undefined
  }
}

/**
 * The browser identities' partitions (`persist:<slug>-identity-<id>`, computed from the identity's id and never
 * stored) under their new name, so their cookies and sign-ins stay. Chromium keeps a `persist:` partition in
 * `<sessionData>/Partitions/<name>`, the name lowercased (ours are lowercase already). Partitions whose name is saved
 * in a session (a chat's `browserPartition`, a browser's `legacyPartition`: `persist:oc-…` and `persist:<slug>-<session>-<chat>`)
 * keep their folder: the saved name still finds it. A partition whose new folder exists already is left as it is.
 * Returns how many moved.
 */
export function renameIdentityPartitions(sessionData: string, log: Log = defaultLog): number {
  const root = join(sessionData, 'Partitions')
  const from = `${LEGACY_NAMES.slug}-identity-`
  const to = `${CURRENT_NAMES.slug}-identity-`
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return 0
  }
  let moved = 0
  for (const name of entries) {
    if (!name.startsWith(from)) continue
    const target = join(root, to + name.slice(from.length))
    if (existsSync(target)) continue
    try {
      renameSync(join(root, name), target)
      moved++
    } catch (error) {
      log(`Could not rename the browser partition ${name}:`, error)
    }
  }
  return moved
}

/**
 * The user's apps (`~/<slug>/apps/`: git repositories, `.staging`, `.archive`) into `~/renshi/apps/`, where
 * `userAppsDir` now looks, while it does not exist yet. The rest of `~/<slug>/` (separate copies, clones) stays: sessions
 * and projects keep their absolute paths, and a git worktree breaks when moved. Skipped when the apps folder is
 * overridden (`RENSHI_APPS_DIR`), and when `~/renshi` is a git repository (someone's clone named so): nothing is put
 * in it, the apps stay where they are and `userAppsDir` finds them there. Returns whether it moved.
 */
export function moveUserApps(home: string, options: { overridden?: boolean; log?: Log } = {}): boolean {
  const { overridden = false, log = defaultLog } = options
  if (overridden) return false
  const legacy = join(home, LEGACY_NAMES.slug, 'apps')
  const current = join(home, CURRENT_NAMES.slug, 'apps')
  try {
    if (!existsSync(legacy) || existsSync(current) || lstatSync(legacy).isSymbolicLink()) return false
    if (existsSync(join(dirname(current), '.git'))) return false
    mkdirSync(dirname(current), { recursive: true })
    renameSync(legacy, current)
    return true
  } catch (error) {
    log(`Could not move ${legacy} to ${current}:`, error)
    return false
  }
}

/** Whether this launch uses the default data folder: only then may a migration move anything outside it. */
let defaultDataFolder = false

/**
 * May a migration move the user's files outside the data folder (the apps folder in their home, a session's files
 * folder in its project)? Only when this launch runs on the default data folder: never with --user-data-dir
 * (`pnpm smoke`, tests), whose throwaway data must not reach the user's real folders. False until `runLegacyMoves`.
 */
export const mayMoveOutsideDataFolder = () => defaultDataFolder

/**
 * Every move of an earlier version's data, once per launch before `app` is ready (`app-identity.ts`): the data folder
 * and its identity partitions; then, on the default data folder only, the user's apps folder in their home. Returns
 * `legacyAppOpen` when the earlier app still has its data folder open: nothing moves, and the launch stops at `ready`
 * before anything is written (`quitIfLegacyAppOpen`).
 */
export function runLegacyMoves(
  paths: { appData: string; userData: string; sessionData: string; defaultUserData: string; home: string; appsOverridden: boolean },
  log: Log = defaultLog,
  inUse?: (dir: string) => boolean
): { legacyAppOpen: boolean } {
  defaultDataFolder = paths.userData === paths.defaultUserData
  const data = moveDataFolder({ appData: paths.appData, current: paths.userData, isDefault: defaultDataFolder, log, inUse })
  if (data && 'inUse' in data) {
    defaultDataFolder = false
    return { legacyAppOpen: true }
  }
  renameIdentityPartitions(paths.sessionData, log)
  if (defaultDataFolder) moveUserApps(paths.home, { overridden: paths.appsOverridden, log })
  return { legacyAppOpen: false }
}

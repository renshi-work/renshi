import { existsSync, statSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ChromeProfile } from '../../../shared'
import { obj, refused, str } from './files'
import type { ReaderOs } from './options'

/**
 * A browser's profiles from its `Local State` (`profile.info_cache`): name, Google account, last use, the avatar's
 * colour and picture. Without a readable `Local State`, the profile folders found ("Default", "Profile 1") by name.
 */

export type ProfileInfo = Omit<ChromeProfile, 'browser' | 'counts'>

/** The Google account's picture is kept only under this size as a data URL (`ChromeProfile.picture`). */
const PICTURE_MAX = 64 * 1024

/** The profiles of the user data folder `root`, or null when it doesn't exist. Throws, in words, when it can't be read. */
export async function readProfileInfos(root: string, browserName: string, os: ReaderOs): Promise<ProfileInfo[] | null> {
  try {
    if (!(await stat(root)).isDirectory()) return null
    await readdir(root)
  } catch (err) {
    if (refused(err)) throw new Error(unreadable(browserName, os), { cause: err })
    return null
  }
  let state: unknown
  try {
    state = JSON.parse(await readFile(join(root, 'Local State'), 'utf8'))
  } catch (err) {
    if (refused(err)) throw new Error(unreadable(browserName, os), { cause: err })
    state = undefined
  }
  const cache = obj(obj(obj(state)?.profile)?.info_cache)
  if (!cache) return scanProfiles(root)
  const infos: ProfileInfo[] = []
  for (const [dir, raw] of Object.entries(cache)) {
    const entry = obj(raw)
    if (!entry || !isProfileDir(root, dir)) continue
    const name = str(entry.name) ?? dir
    const active = typeof entry.active_time === 'number' && entry.active_time > 0 ? Math.round(entry.active_time * 1000) : undefined
    infos.push({
      dir,
      name,
      email: str(entry.user_name),
      color: cssColor(entry.profile_highlight_color) ?? cssColor(entry.default_avatar_fill_color),
      initial: initialOf(name),
      picture: await pictureOf(join(root, dir), entry.gaia_picture_file_name),
      lastUsedAt: active
    })
  }
  return infos.sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
}

/** A profile's folder name from `Local State` (or the caller), only when it is one folder right under `root`. */
export function isProfileDir(root: string, dir: string): boolean {
  if (!dir || dir === '.' || dir === '..' || /[/\\]/.test(dir)) return false
  try {
    return statSync(join(root, dir)).isDirectory()
  } catch {
    return false
  }
}

async function scanProfiles(root: string): Promise<ProfileInfo[]> {
  const dirs = (await readdir(root).catch(() => [] as string[])).filter(
    (d) => (d === 'Default' || /^Profile \d+$/.test(d)) && existsSync(join(root, d, 'Preferences'))
  )
  return dirs.sort().map((dir) => ({ dir, name: dir, initial: initialOf(dir) }))
}

function unreadable(browserName: string, os: ReaderOs): string {
  return os === 'mac'
    ? `Renshi can’t read ${browserName}’s profiles: macOS keeps their folder from it. Allow Renshi in System Settings › Privacy & Security › Full Disk Access, then try again.`
    : `Renshi can’t read ${browserName}’s profiles: their folder doesn’t let your user read it.`
}

/** Chromium keeps colours as signed ARGB integers. */
export function cssColor(argb: unknown): string | undefined {
  if (typeof argb !== 'number' || !Number.isInteger(argb)) return undefined
  return `#${((argb >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`
}

function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?'
}

async function pictureOf(folder: string, file: unknown): Promise<string | undefined> {
  const name = str(file)
  if (!name || basename(name) !== name) return undefined
  try {
    const url = `data:image/png;base64,${(await readFile(join(folder, name))).toString('base64')}`
    return url.length <= PICTURE_MAX ? url : undefined
  } catch {
    return undefined
  }
}

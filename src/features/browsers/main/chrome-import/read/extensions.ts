import { isAbsolute, join, relative, resolve } from 'node:path'
import { localize, readManifestNow, type Manifest } from '../../extensions/manifest'
import type { ImportExtension } from '../types'
import { obj, readJson, str } from './files'

/**
 * A profile's extensions, from `extensions.settings` in `Preferences` and `Secure Preferences` (macOS and Windows keep
 * them in the second), the person's own only: the browser's (component, `location` 5 and 10) and those it installed by
 * default are left out, so are themes, apps and the ones turned off. From the store: `from_webstore`, or installed
 * from it (`location` 1 with the store's update address). Names come from the manifest, `__MSG_` resolved.
 */

/** `location` values: Chromium's `ManifestLocation`. */
const INTERNAL = 1
const UNPACKED = 4
const BROWSERS_OWN = new Set([5, 10])
const STORE_UPDATE = /^https:\/\/(clients2\.google\.com\/service\/update2\/crx|update\.googleapis\.com\/service\/update2)/i

export async function readExtensions(profile: string): Promise<ImportExtension[]> {
  const settings = (file: string) => readJson(join(profile, file)).then((p) => obj(obj(obj(p)?.extensions)?.settings) ?? {})
  const [plain, secure] = await Promise.all([settings('Preferences'), settings('Secure Preferences')])
  const out: ImportExtension[] = []
  for (const id of new Set([...Object.keys(plain), ...Object.keys(secure)])) {
    if (!/^[a-p]{32}$/.test(id)) continue
    const entry = { ...obj(plain[id]), ...obj(secure[id]) }
    const location = typeof entry.location === 'number' ? entry.location : undefined
    if (location === undefined || BROWSERS_OWN.has(location) || entry.was_installed_by_default === true || turnedOff(entry)) continue
    const folder = folderOf(profile, entry.path, location)
    const manifest = (obj(entry.manifest) as Manifest | undefined) ?? (folder ? readManifestNow(folder) : null)
    if (!manifest || manifest.theme || manifest.app) continue
    const [name] = folder ? await localize(manifest, folder, [str(manifest.name)]) : [str(manifest.name)]
    const updateUrl = str(manifest.update_url) ?? ''
    out.push({
      id,
      name: name && !name.startsWith('__MSG_') ? name : id,
      version: str(manifest.version) ?? '',
      fromStore: location !== UNPACKED && (entry.from_webstore === true || (location === INTERNAL && STORE_UPDATE.test(updateUrl)))
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function turnedOff(entry: Record<string, unknown>): boolean {
  const reasons = entry.disable_reasons
  if (Array.isArray(reasons) ? reasons.length > 0 : typeof reasons === 'number' && reasons !== 0) return true
  return entry.state === 0
}

/** Its folder: an installed one's under `Extensions/`, an unpacked one's where it was loaded from. */
function folderOf(profile: string, path: unknown, location: number): string | undefined {
  const p = str(path)
  if (!p) return undefined
  if (isAbsolute(p)) return location === UNPACKED ? p : undefined
  const base = join(profile, 'Extensions')
  const folder = resolve(base, p)
  const rel = relative(base, folder)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? folder : undefined
}

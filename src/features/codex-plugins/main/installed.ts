import { readFile, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { OPENAI_BROWSER_PLUGINS } from '../../agents/main'
import type { CodexPlugin } from '../shared'

/**
 * Codex's answer to `plugin/installed` (`codex app-server`, 0.180), the parts read here. Remote plugins (installed from
 * ChatGPT) have no `source.path` and no local icon in it: their files are in Codex's cache.
 */
interface InstalledResponse {
  marketplaces?: Array<{
    name?: string
    plugins?: Array<{
      id?: string
      name?: string
      installed?: boolean
      enabled?: boolean
      localVersion?: string | null
      source?: { type?: string; path?: string | null }
      interface?: { displayName?: string | null; shortDescription?: string | null; composerIcon?: string | null; logo?: string | null } | null
    }>
  }>
}

/** A plugin Codex lists, with where its files are on this computer. */
export interface InstalledPlugin {
  /** Its icon not yet read (`withIcons`). */
  plugin: CodexPlugin
  /** Its package's folder: `source.path` (local), else `$CODEX_HOME/plugins/cache/<marketplace>/<name>/<localVersion>`. */
  root?: string
  /** `<root>/skills`, named `<name>:<skill>` by Codex. */
  skillsDir?: string
  /** Its composer icon, else its logo: an absolute path Codex resolved, read by `withIcons`. */
  iconPath?: string
}

/** A name or marketplace Codex accepts in a tag (`plugin://<name>@<marketplace>`): nothing that would end the link. */
const SAFE_PART = /^[\w.-]+$/
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const BROWSERS = new Set<string>(OPENAI_BROWSER_PLUGINS)
/** Longest display name kept: the pill, the "[Attachment n: …]" placeholder and the tag carry it. */
const MAX_DISPLAY_NAME = 80

/**
 * A plugin's display name as Renshi shows and sends it (its author wrote it): one line, no `[`, `]` or `\` (they would end
 * the tag's text), no control characters, at most `MAX_DISPLAY_NAME`; `name` when nothing is left.
 */
export function safeDisplayName(displayName: unknown, name: string): string {
  if (typeof displayName !== 'string') return name
  // eslint-disable-next-line no-control-regex
  const line = displayName.replace(/[[\]\\\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
  return [...line].slice(0, MAX_DISPLAY_NAME).join('').trim() || name
}

/**
 * The plugins Codex has installed and switched on, as `plugin/installed` gives them: never OpenAI's browser plugins,
 * which Renshi's processes turn off. Null: an answer of another shape (a newer Codex), read as unreadable.
 */
export function parseInstalled(answer: unknown, codexHome: string): InstalledPlugin[] | null {
  const marketplaces = (answer as InstalledResponse | null)?.marketplaces
  if (!Array.isArray(marketplaces)) return null
  const found: InstalledPlugin[] = []
  const seen = new Set<string>()
  for (const marketplace of marketplaces) {
    const market = text(marketplace?.name)
    if (!market || !SAFE_PART.test(market) || !Array.isArray(marketplace.plugins)) continue
    for (const p of marketplace.plugins) {
      const name = text(p?.name)
      if (!name || !SAFE_PART.test(name) || p.installed !== true || p.enabled !== true) continue
      const id = `${name}@${market}`
      if (BROWSERS.has(id) || seen.has(id)) continue
      seen.add(id)
      const ui = p.interface ?? {}
      const version = text(p.localVersion)
      const local = p.source?.type === 'local' ? text(p.source.path) : undefined
      const root = local ?? (version && SAFE_PART.test(version) ? join(codexHome, 'plugins', 'cache', market, name, version) : undefined)
      const description = text(ui.shortDescription)
      const iconPath = [ui.composerIcon, ui.logo].map(text).find((path) => path && isAbsolute(path))
      found.push({
        plugin: { id, name, marketplace: market, displayName: safeDisplayName(ui.displayName, name), ...(description && { description }) },
        ...(root && { root, skillsDir: join(root, 'skills') }),
        ...(iconPath && { iconPath })
      })
    }
  }
  return found
}

/** Icons bigger than this stay out: they go to the renderer with every list and in each pill's ref.json. */
export const ICON_MAX_BYTES = 256 * 1024
const ICON_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
}

/** A local picture as a data URL; none for another type, a missing file or one over `ICON_MAX_BYTES`. */
export async function iconDataUrl(path: string): Promise<string | undefined> {
  const type = ICON_TYPES[extname(path).toLowerCase()]
  if (!type) return undefined
  try {
    if ((await stat(path)).size > ICON_MAX_BYTES) return undefined
    return `data:${type};base64,${(await readFile(path)).toString('base64')}`
  } catch {
    return undefined
  }
}

/**
 * A remote plugin's icon: Codex gives only its `logoUrl` (never fetched), but the package it cached names its local
 * files in `.codex-plugin/plugin.json` (`interface.composerIcon`, else `logo`), relative to the package.
 */
async function packageIcon(root: string): Promise<string | undefined> {
  for (const manifest of [join(root, '.codex-plugin', 'plugin.json'), join(root, 'plugin.json')]) {
    let ui: { composerIcon?: unknown; logo?: unknown } | undefined
    try {
      ui = (JSON.parse(await readFile(manifest, 'utf8')) as { interface?: typeof ui }).interface
    } catch {
      continue
    }
    for (const named of [ui?.composerIcon, ui?.logo].map(text)) {
      if (!named) continue
      const path = resolve(root, named)
      const inside = relative(root, path)
      if (inside && !inside.startsWith('..') && !isAbsolute(inside)) return path
    }
    return undefined
  }
  return undefined
}

/** Each plugin with its icon read (`CodexPlugin.icon`), when it has a small local one. */
export async function withIcons(plugins: InstalledPlugin[]): Promise<InstalledPlugin[]> {
  return Promise.all(
    plugins.map(async (found) => {
      const path = found.iconPath ?? (found.root ? await packageIcon(found.root) : undefined)
      const icon = path ? await iconDataUrl(path) : undefined
      return icon ? { ...found, plugin: { ...found.plugin, icon } } : found
    })
  )
}

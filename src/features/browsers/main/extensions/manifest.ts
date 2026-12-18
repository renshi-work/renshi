import { readFile, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ExtensionGap, ExtensionSupport } from '../../shared'
import { knownExtension } from './known'

/**
 * What an extension's `manifest.json` says, in the user's words: its (localized) name, icon, popup and options, what
 * it can do (`can`, from its permissions and host permissions), what Renshi's browser lacks for it (`gaps`) and how
 * much of it works (`support`). Computed from the files each time, never stored; settings keep only `granted`.
 */

/** A manifest that cannot be used, in words for the person adding it. */
export class ManifestError extends Error {}

export type Manifest = Record<string, unknown> & {
  name?: unknown
  version?: unknown
  manifest_version?: unknown
  default_locale?: unknown
}

/** Reads `folder/manifest.json` (a BOM allowed). `shown`: the folder as the message names it ("~/code/x"). */
export async function readManifest(folder: string, shown = folder): Promise<Manifest> {
  let text: string
  try {
    text = await readFile(join(folder, 'manifest.json'), 'utf8')
  } catch {
    throw new ManifestError(`No manifest.json in ${shown}. Pick the folder that holds it.`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new ManifestError(`The manifest.json in ${shown} is not valid JSON.`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ManifestError(`The manifest.json in ${shown} is not an extension’s.`)
  return parsed as Manifest
}

/** A path the manifest names, inside the extension's folder; null when it would leave it. */
function inside(folder: string, path: string): string | null {
  const target = resolve(folder, path.replace(/^\/+/, ''))
  const rel = relative(folder, target)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? target : null
}

const str = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined)
const obj = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])

/** `__MSG_name__` strings resolved from `_locales/<default_locale>/messages.json` (keys case-blind), else left as they are. */
export async function localize(manifest: Manifest, folder: string, texts: (string | undefined)[]): Promise<(string | undefined)[]> {
  if (!texts.some((t) => t?.startsWith('__MSG_'))) return texts
  const locale = str(manifest.default_locale)
  let messages: Record<string, string> = {}
  if (locale && /^[\w-]+$/.test(locale)) {
    try {
      const raw = JSON.parse((await readFile(join(folder, '_locales', locale, 'messages.json'), 'utf8')).replace(/^\uFEFF/, '')) as unknown
      messages = Object.fromEntries(
        Object.entries(obj(raw) ?? {}).flatMap(([key, value]) => {
          const message = str(obj(value)?.message)
          return message ? [[key.toLowerCase(), message]] : []
        })
      )
    } catch {
      messages = {}
    }
  }
  return texts.map((text) => text?.replace(/__MSG_(\w+?)__/g, (whole, key: string) => messages[key.toLowerCase()] ?? whole))
}

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
}
const ICON_BYTES = 256 * 1024

/** Its icon as a data URL: the largest of `icons` up to 128 px (else the smallest above), else its action's. */
export async function iconOf(manifest: Manifest, folder: string): Promise<string | undefined> {
  const sized = (value: unknown): [number, string][] => {
    const single = str(value)
    if (single) return [[0, single]]
    return Object.entries(obj(value) ?? {}).flatMap(([size, path]) => (str(path) ? [[Number(size) || 0, path as string]] : []))
  }
  const pick = (list: [number, string][]) => {
    const fitting = list.filter(([s]) => s <= 128).sort((a, b) => b[0] - a[0])
    return (fitting[0] ?? list.sort((a, b) => a[0] - b[0])[0])?.[1]
  }
  const action = obj(manifest.action) ?? obj(manifest.browser_action)
  const path = pick(sized(manifest.icons)) ?? pick(sized(action?.default_icon))
  const type = path && IMAGE_TYPES[extname(path).toLowerCase()]
  const file = path && type ? inside(folder, path) : null
  if (!file) return undefined
  try {
    if ((await stat(file)).size > ICON_BYTES) return undefined
    return `data:${type};base64,${(await readFile(file)).toString('base64')}`
  } catch {
    return undefined
  }
}

export const hasPopup = (manifest: Manifest): boolean => !!str((obj(manifest.action) ?? obj(manifest.browser_action))?.default_popup)

/** Its options page, relative to its folder, if any. */
export const optionsPage = (manifest: Manifest): string | undefined => str(obj(manifest.options_ui)?.page) ?? str(manifest.options_page)

/**
 * The access it asks for and the user agrees to by adding it: its permissions, host permissions and the sites of its
 * content scripts, sorted. Optional permissions are not in it (`chrome.permissions.request` is refused in v1).
 */
export function grantedOf(manifest: Manifest): string[] {
  const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts.flatMap((s) => strings(obj(s)?.matches)) : []
  return [...new Set([...strings(manifest.permissions), ...strings(manifest.host_permissions), ...scripts])].sort()
}

/** One thing it can do: the consent's line, and the words of "asks for more: …" (4k). */
export interface Access {
  line: string
  ask: string
}

const PERMISSION_WORDS: Record<string, (identity: string) => Access> = {
  bookmarks: () => ({ line: 'Read and change your bookmarks', ask: 'reading and changing your bookmarks' }),
  history: () => ({ line: 'Read and change your browsing history', ask: 'reading and changing your browsing history' }),
  topSites: () => ({ line: 'See the sites you visit most', ask: 'seeing the sites you visit most' }),
  sessions: () => ({ line: 'See your recently closed tabs', ask: 'seeing your recently closed tabs' }),
  tabs: (identity) => ({ line: `See the address of every page you open in ${identity}`, ask: 'seeing the address of every page you open' }),
  webNavigation: (identity) => ({ line: `See the address of every page you open in ${identity}`, ask: 'seeing the address of every page you open' }),
  notifications: () => ({ line: 'Show notifications', ask: 'showing notifications' }),
  downloads: () => ({ line: 'Manage your downloads', ask: 'managing your downloads' }),
  geolocation: () => ({ line: 'Know where you are', ask: 'knowing where you are' }),
  desktopCapture: () => ({ line: 'Record your screen', ask: 'recording your screen' }),
  tabCapture: () => ({ line: 'Record your screen', ask: 'recording your screen' }),
  nativeMessaging: () => ({ line: 'Talk to apps on this computer', ask: 'talking to apps on this computer' }),
  management: () => ({ line: 'Manage your other extensions', ask: 'managing your other extensions' }),
  privacy: () => ({ line: 'Change your privacy settings', ask: 'changing your privacy settings' }),
  proxy: () => ({ line: 'Change how you connect to the internet', ask: 'changing how you connect to the internet' }),
  contentSettings: () => ({ line: 'Change what sites may use (camera, microphone, cookies…)', ask: 'changing what sites may use' }),
  debugger: () => ({ line: 'Read and change everything in the pages it debugs', ask: 'debugging pages' }),
  declarativeNetRequest: () => ({ line: 'Block content on any page', ask: 'blocking content on pages' }),
  pageCapture: () => ({ line: 'Save the pages you open', ask: 'saving the pages you open' }),
  'identity.email': () => ({ line: 'Know your email address', ask: 'knowing your email address' })
}

/** A host pattern's site ("github.com"), `*` for every site, or null for one that is no web site (file://, extension pages). */
function siteOf(pattern: string): string | null {
  if (pattern === '<all_urls>') return '*'
  const match = /^(\*|https?|wss?|ftp|file):\/\/([^/]*)/.exec(pattern)
  if (!match || match[1] === 'file') return null
  const host = match[2].replace(/:.*$/, '')
  if (host === '*') return '*'
  return host.replace(/^\*\./, '').replace(/^\.+/, '') || null
}

const isHostPattern = (entry: string) => entry === '<all_urls>' || entry.includes('://')

function sitesOf(granted: string[]): { all: boolean; sites: string[] } {
  const sites = [...new Set(granted.filter(isHostPattern).flatMap((p) => siteOf(p) ?? []))]
  return { all: sites.includes('*'), sites: sites.filter((s) => s !== '*').sort() }
}

function siteAccess(all: boolean, sites: string[], identity: string): Access | null {
  if (all) return { line: `Read and change your data on every site you open in ${identity}`, ask: 'reading and changing your data on every site' }
  if (!sites.length) return null
  const more = sites.length - 1
  const which = more === 0 ? sites[0] : more === 1 ? `${sites[0]} and ${sites[1]}` : `${sites[0]} and ${more} other sites`
  return { line: `Read and change your data on ${which}`, ask: `reading and changing your data on ${which}` }
}

/** The non-site lines, deduplicated; with every site, what that already covers (tabs, webNavigation) is not said again. */
function permissionAccess(granted: string[], identity: string, allSites: boolean): Access[] {
  const out: Access[] = []
  const add = (access: Access) => {
    if (!out.some((a) => a.line === access.line)) out.push(access)
  }
  const has = new Set(granted)
  if (has.has('clipboardRead') && has.has('clipboardWrite'))
    add({ line: 'Read and change what you copy and paste', ask: 'reading and changing what you copy and paste' })
  else if (has.has('clipboardRead')) add({ line: 'Read what you copy and paste', ask: 'reading what you copy and paste' })
  else if (has.has('clipboardWrite')) add({ line: 'Change what you copy and paste', ask: 'changing what you copy and paste' })
  for (const permission of granted) {
    if (allSites && (permission === 'tabs' || permission === 'webNavigation')) continue
    const words = PERMISSION_WORDS[permission]
    if (words) add(words(identity))
  }
  return out
}

/** What `granted` lets it do, in the consent's order: sites first. */
export function accessOf(granted: string[], identity: string): Access[] {
  const { all, sites } = sitesOf(granted)
  const site = siteAccess(all, sites, identity)
  return [...(site ? [site] : []), ...permissionAccess(granted, identity, all)]
}

/** What `next` lets it do that `before` did not (an update's: empty = nothing new to ask, it updates silently). */
export function newAccess(before: string[], next: string[], identity: string): Access[] {
  const old = sitesOf(before)
  const now = sitesOf(next)
  const covered = (site: string) => old.sites.some((o) => o === site || site.endsWith(`.${o}`))
  const site = old.all ? null : siteAccess(now.all, now.sites.filter((s) => !covered(s)), identity)
  const oldLines = new Set(permissionAccess(before, identity, old.all).map((a) => a.line))
  // Tabs and webNavigation said nothing new while every site was granted; they still say nothing once every site is.
  return [...(site ? [site] : []), ...permissionAccess(next, identity, now.all || old.all).filter((a) => !oldLines.has(a.line))]
}

interface GapRule {
  /** Permissions (or manifest keys, `key:`) that need it. */
  needs: string[]
  gap: ExtensionGap
  /** It is what the extension is for: most of it will not work (2f). */
  core?: boolean
}

/** What Renshi's browser does not give extensions (Electron 45 + electron-chrome-extensions 4.10.0; wave 2's matrix checks it). */
const GAP_RULES: GapRule[] = [
  {
    needs: ['nativeMessaging'],
    gap: { what: 'Working with its app on this computer.', why: 'Renshi can’t connect an extension to another app.' }
  },
  {
    needs: ['desktopCapture', 'tabCapture'],
    gap: { what: 'Recording the screen, a tab or the camera.', why: 'Renshi’s browser does not offer these to extensions.' },
    core: true
  },
  { needs: ['identity'], gap: { what: 'Signing in with your Google account.', why: 'Renshi’s browser is not signed in to Google.' } },
  { needs: ['sidePanel', 'key:side_panel'], gap: { what: 'Its side panel.', why: 'Renshi’s browser has no side panel.' } },
  { needs: ['tts', 'ttsEngine'], gap: { what: 'Reading text aloud.', why: 'Renshi’s browser does not offer speech to extensions.' } },
  { needs: ['bookmarks'], gap: { what: 'Your bookmarks.', why: 'Renshi’s bookmarks are not given to extensions.' } },
  { needs: ['history', 'topSites', 'sessions'], gap: { what: 'Your browsing history.', why: 'Renshi’s history is not given to extensions.' } },
  { needs: ['downloads'], gap: { what: 'Managing your downloads.', why: 'Renshi’s downloads are not given to extensions.' } },
  { needs: ['proxy'], gap: { what: 'Changing how you connect to the internet.', why: 'Renshi’s browser does not let extensions set a proxy.' } },
  { needs: ['debugger'], gap: { what: 'Debugging pages.', why: 'Renshi keeps page debugging to itself.' } },
  { needs: ['pageCapture'], gap: { what: 'Saving whole pages.', why: 'Renshi’s browser does not offer it to extensions.' } }
]

/** Why it cannot load at all (the consent has no "Add anyway"), else undefined. */
export function refusalOf(manifest: Manifest): string | undefined {
  const version = manifest.manifest_version
  if (version === 2) return 'It is built for an old version of Chrome (manifest version 2) that Chrome itself no longer runs.'
  if (version !== 3) return 'Its manifest.json says no manifest version Renshi can run.'
  if (!str(manifest.name)) return 'Its manifest.json has no name.'
  if (!str(manifest.version)) return 'Its manifest.json has no version.'
  return undefined
}

/** What does not work in Renshi and how much of it works (`known.ts` first, then the rules). */
export function gapsOf(id: string, manifest: Manifest): { gaps: ExtensionGap[]; support: ExtensionSupport } {
  if (refusalOf(manifest)) return { gaps: [], support: 'none' }
  const known = knownExtension(id)
  const asked = new Set([...strings(manifest.permissions), ...Object.keys(manifest).map((k) => `key:${k}`)])
  const rules = GAP_RULES.filter((rule) => rule.needs.some((n) => asked.has(n)))
  // A side panel is the whole of an extension with no popup and no content script.
  const sidePanelOnly = rules.some((r) => r.needs.includes('sidePanel')) && !hasPopup(manifest) && !Array.isArray(manifest.content_scripts)
  const gaps = known?.gaps ?? rules.map((r) => r.gap)
  const support: ExtensionSupport =
    known?.support ?? (!gaps.length ? 'full' : rules.some((r) => r.core) || sidePanelOnly ? 'most-missing' : 'partial')
  return { gaps, support }
}

/** Everything the consent, Settings and the toolbar read of an extension's files (nothing stored). */
export interface ExtensionFacts {
  name: string
  version: string
  description?: string
  icon?: string
  popup: boolean
  options?: string
  granted: string[]
  gaps: ExtensionGap[]
  support: ExtensionSupport
  refused?: string
  /** The one thing to know once added (2d). */
  note?: string
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/** What a manifest says once its texts are localized and its icon read (the store's page gives both for its button). */
export function describeManifest(
  id: string,
  manifest: Manifest,
  read: { name?: string; description?: string; icon?: string }
): ExtensionFacts {
  const { gaps, support } = gapsOf(id, manifest)
  const note =
    knownExtension(id)?.note ?? (gaps.length ? `Not in Renshi: ${gaps.map((g) => lowerFirst(g.what).replace(/\.$/, '')).join('; ')}.` : undefined)
  const options = optionsPage(manifest)
  const refused = refusalOf(manifest)
  const description = read.description?.trim().slice(0, 300)
  return {
    name: (read.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || id,
    version: str(manifest.version) ?? '',
    ...(description && { description }),
    ...(read.icon && { icon: read.icon }),
    popup: hasPopup(manifest),
    ...(options && { options }),
    granted: grantedOf(manifest),
    gaps,
    support,
    ...(refused && { refused }),
    ...(note && { note })
  }
}

/** Reads an extension's folder (`manifest` already read from it): its texts localized, its icon. */
export async function factsOf(id: string, folder: string, manifest: Manifest): Promise<ExtensionFacts> {
  const [name, description] = await localize(manifest, folder, [str(manifest.name), str(manifest.description)])
  return describeManifest(id, manifest, { name, description, icon: await iconOf(manifest, folder) })
}

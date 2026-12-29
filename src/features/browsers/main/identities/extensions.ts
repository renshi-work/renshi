import { EXTENSION_ID, type ChromeImportRecord, type IdentityExtension } from '../../shared'
import type { BrowserSettings as Settings } from './types'

/**
 * An identity's Chrome extensions as settings keep them (`BrowserIdentity.extensions`, in the toolbar's order): the
 * rules of the `extension.*` settings actions. `extension.set` is the user's switches (from the window); `extension.save`
 * and `extension.remove` are the installer's, main only (`MAIN_ONLY_EXTENSION_ACTIONS`), since the files are main's.
 * No agent tool reaches any of them (`EXTENSION_ACCESS`).
 */

function identityOf(settings: Settings, identity: string) {
  const found = settings.browserIdentities.find((i) => i.id === identity)
  if (!found) throw new Error('That browser identity no longer exists.')
  return found
}

function withExtensions(settings: Settings, identity: string, list: IdentityExtension[]): Partial<Settings> {
  const extensions = list.length ? list : undefined
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === identity ? { ...i, extensions } : i)) }
}

/** The user's switches: turned off, pinned to the toolbar, "Agents can use it" (an absent key: unchanged). */
export function setExtension(
  settings: Settings,
  identity: string,
  id: string,
  change: { off?: boolean; pinned?: boolean; agents?: boolean }
): Partial<Settings> {
  const list = identityOf(settings, identity).extensions ?? []
  const existing = list.find((e) => e.id === id)
  if (!existing) throw new Error('That extension is no longer on this identity.')
  if (change.off === false && existing.pendingUpdate) throw new Error(`Review what ${existing.name}’s update asks for before turning it on.`)
  const next: IdentityExtension = { ...existing }
  const flag = (key: 'off' | 'pinned' | 'agents', value: boolean | undefined) => {
    if (value === undefined) return
    if (value) next[key] = true
    else delete next[key]
  }
  flag('off', change.off)
  flag('pinned', change.pinned)
  flag('agents', change.agents)
  return withExtensions(
    settings,
    identity,
    list.map((e) => (e.id === id ? next : e))
  )
}

/** The installer adds an extension (last) or replaces its record (an update, a reload, a reviewed update). */
export function saveExtension(settings: Settings, identity: string, extension: IdentityExtension): Partial<Settings> {
  const list = identityOf(settings, identity).extensions ?? []
  if (!EXTENSION_ID.test(extension.id)) throw new Error(`"${extension.id}" is not an extension id.`)
  const name = extension.name.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!name) throw new Error('An extension needs a name.')
  if (!extension.version.trim()) throw new Error('An extension needs a version.')
  if (extension.source.kind === 'unpacked' && !extension.source.path.trim()) throw new Error('An unpacked extension needs its folder.')
  // An update that asks for more waits with the extension off: it never runs with access the user did not grant.
  if (extension.pendingUpdate && !extension.off) throw new Error('An extension whose update waits for review stays off.')
  const saved: IdentityExtension = { ...extension, name }
  const at = list.findIndex((e) => e.id === extension.id)
  return withExtensions(settings, identity, at === -1 ? [...list, saved] : list.map((e, i) => (i === at ? saved : e)))
}

/** The installer took an extension off the identity (its files and its storage are main's to delete). */
export function removeExtension(settings: Settings, identity: string, id: string): Partial<Settings> {
  const list = identityOf(settings, identity).extensions ?? []
  if (!list.some((e) => e.id === id)) return {}
  return withExtensions(
    settings,
    identity,
    list.filter((e) => e.id !== id)
  )
}

/** An import from Chrome ended (`chrome-import/`): what it brought over, on the identity's Chrome row. Main's alone. */
export function recordImport(settings: Settings, identity: string, record: ChromeImportRecord): Partial<Settings> {
  const found = identityOf(settings, identity)
  return {
    browserIdentities: settings.browserIdentities.map((i) => (i.id === found.id ? { ...i, fromChrome: record } : i))
  }
}

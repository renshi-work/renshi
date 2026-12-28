import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  appInProject as inProject,
  connectorsToSave,
  type AppAccount,
  type AppHolder,
  type AppManifest,
  type AppPreviewState,
  type AppSource,
  type AppInstallation,
  accountHolderId,
  accountsOf,
  appHolder,
  holderOrAccount,
  isFirstAccount,
  fillsEmpty,
  isOptionalKey,
  isPreviewHolder,
  isSecretKey,
  frozenKeyHosts,
  manifestKeyHosts,
  parseHolderId,
  previewSource
} from '../../shared'
import { readManifest } from '../build/compile'
import { DB_FILE } from '../data/data'
import { userData } from '../electron'
import { applySettingsAction, appsHost, getSettings, knownProject } from '../host'
import type { FetchScope } from '../server/fetch'
import { appDir } from '../sharing/folders'

/**
 * Whose keys and servers: an installation's, or a preview's own (`AppHolder`), and where an app's files and data
 * are. A leaf of the feature's main side: the keys, the servers and the runtime all read it.
 */

/** The folder of every holder's data. */
export const appDataRoot = () => join(userData(), 'app-data')

/** Each installation's data (its SQLite database, its server's files); an app's preview in a session has its own. */
export function appDataDir(source: AppSource): string {
  const root = appDataRoot()
  if (source.kind === 'installation') {
    if (!/^[\w-]+$/.test(source.installationId)) throw new Error('Not an installation id.')
    return join(root, source.installationId)
  }
  const dir = join(root, `preview-${source.sessionId}--${source.artifactId}`.replace(/[^\w.-]/g, '_'))
  adoptLegacyPreviewData(source, dir)
  return dir
}

export const installation = (id: string): AppInstallation | undefined => getSettings().apps.find((a) => a.id === id)

/** An installation's name as the agent may name it: with its id when another has the same one. */
export function installationLabel(found: AppInstallation): string {
  const same = (a: AppInstallation) => a.name.toLowerCase() === found.name.toLowerCase()
  return getSettings().apps.filter(same).length > 1 ? `${found.name} (id ${found.id})` : found.name
}

/** The installed app the agent means, by its name (any case) or id; throws with the choices when there is none, or several. */
export function installationNamed(wanted: string): AppInstallation {
  const { apps } = getSettings()
  const name = wanted.trim()
  const byId = apps.find((a) => a.id === name)
  const found = byId ? [byId] : apps.filter((a) => a.name.toLowerCase() === name.toLowerCase())
  if (!found.length) throw new Error(`No installed app named "${name}". Installed: ${apps.map(installationLabel).join(', ') || 'none'}.`)
  if (found.length > 1) throw new Error(`Several installed apps are named "${name}": give the id instead, one of ${found.map((a) => a.id).join(', ')}.`)
  return found[0]
}

export function appFolder(source: AppSource): string {
  if (source.kind === 'artifact') {
    return appsHost().artifactFolder(source.sessionId, source.artifactId)
  }
  const found = installation(source.installationId)
  if (!found) throw new Error('This app is not installed any more.')
  return appDir(found.app)
}

// ---- whose keys and servers: an installation's, or a preview's own -------------------------------

/**
 * Keys (manifest `keys`), by `<holder id>:<name>`: an installation's id, or a preview's (`artifact:<session>:<artifact>`)
 * for a key entered while the app was being built, until its first Install moves it.
 */
export const keyStore = {
  get: (id: string) => appsHost().secrets.get(id),
  set: (id: string, secret: string | null) => appsHost().secrets.set(id, secret),
  ids: () => appsHost().secrets.ids(),
  prune: (keep: (id: string) => boolean) => appsHost().secrets.prune(keep)
}

/** What holds a source's keys and servers' state now: its installation, the one made from a preview, else the preview. */
export const sourceHolder = (source: AppSource): AppHolder | undefined => appHolder(getSettings(), source)
/** A holder by its id: an installation, a preview, or (SDK 1.6) an installation's account after the first, `<id>~<account>`. */
export const holder = (id: string): AppHolder | undefined => holderOrAccount(getSettings(), id)

/** Whose a holder is: the installation an account's holder belongs to, else the holder itself. */
export const ownerId = (id: string): string => (isPreviewHolder(id) ? id : parseHolderId(id).holder)

/** Whether a holder id names an account after the first (its keys only, no servers of its own). */
export const isAccountHolder = (id: string): boolean => ownerId(id) !== id

/** Every account of a holder (`accountsOf`): an installation's flat keys as `1` when it has any, then its `accounts`. */
export const holderAccounts = (found: AppHolder): AppAccount[] => accountsOf({ ...found, accounts: found.installation?.accounts })

/** An installed app's manifest. */
export const appManifest = (appId: string): AppManifest => readManifest(appDir(appId))

/** Where a holder's app files are: the installed app's folder, or the preview's artifact. */
export function holderFolder(id: string): string {
  const source = previewSource(id)
  if (source) return appFolder(source)
  const found = installation(ownerId(id))
  if (!found) throw new Error('This app is not installed any more.')
  return appDir(found.app)
}

/** A holder's manifest; undefined when its files cannot be read (a deleted artifact, a broken manifest). */
export function holderManifest(id: string): AppManifest | undefined {
  try {
    return readManifest(holderFolder(id))
  } catch {
    return undefined
  }
}

/** Whether an installation's tools and skills are in the chats of a project (its path, or No project's): see `shared/places.ts`. */
export const appInProject = (found: AppInstallation, project: string): boolean => inProject(found, project, holderManifest(found.id), knownProject(project))

/** A holder's name: the installation's ("Linear · Globex"), or the app's for a preview ("Sentry triage"). */
export const holderName = (id: string): string => installation(ownerId(id))?.name ?? holderManifest(id)?.name ?? 'The app'

/**
 * Whether a saved key (`<holder id>:<NAME>`) is one its app still asks for: the holder is there and its manifest now
 * names the key. One an update dropped, or of an uninstalled app, a removed account (`<id>~<account>:<NAME>`) or a deleted
 * preview, is not.
 */
export function keyInUse(id: string): boolean {
  const at = id.lastIndexOf(':')
  if (at <= 0) return false
  const name = id.slice(at + 1)
  const holderId = id.slice(0, at)
  if (isAccountHolder(holderId) && !holder(holderId)) return false
  return !!holderManifest(holderId)?.keys?.some((k) => k.name === name)
}

/** Saves a holder's keys, checks and servers' state: an installation through `app.save`, a preview through `app.preview.save`. */
export function saveHolder(id: string, patch: Pick<AppHolder, 'keys' | 'keyValues' | 'keyChecks' | 'keyHosts' | 'connectors'>) {
  const saved = { ...patch, ...(patch.connectors && connectorsToSave(patch.connectors)) }
  if (isPreviewHolder(id)) {
    const before = getSettings().appPreviews?.[id]
    const source = previewSource(id)!
    const next: AppPreviewState = { ...before, sessionId: source.sessionId, artifactId: source.artifactId, ...saved }
    applySettingsAction({ type: 'app.preview.save', id, preview: next })
    return
  }
  const owner = ownerId(id)
  const found = installation(owner)
  if (!found) throw new Error('This app is not installed any more.')
  if (owner === id) return applySettingsAction({ type: 'app.save', installation: { ...found, ...saved } })
  // An account after the first: its keys, checks and hosts, in its entry of `accounts` (it has no servers).
  const account = parseHolderId(id).account
  if (!found.accounts?.some((a) => a.id === account)) throw new Error('This account is not there any more.')
  const { connectors: _none, ...changed } = patch
  applySettingsAction({ type: 'app.save', installation: { ...found, accounts: found.accounts.map((a) => (a.id === account ? { ...a, ...changed } : a)) } })
}

/** A key a holder has: a plain one is in its settings, a secret one in the keychain. */
export const savedKey = (found: AppHolder | undefined, name: string): string | undefined =>
  found?.keys?.includes(name) ? (found.keyValues?.[name] ?? keyStore.get(`${found.id}:${name}`)) : undefined

/**
 * Where a holder's secret keys may go, frozen (`frozenKeyHosts`). A holder with keys from before they were frozen gets
 * them derived once from its current manifest and saved.
 */
export function keyHostsOf(found: AppHolder, manifest: AppManifest | undefined, name: string): string[] {
  const frozen = frozenKeyHosts(found, manifest, name)
  if (frozen) return frozen
  if (!found.keys?.length || !manifest) return []
  const keyHosts = manifestKeyHosts(manifest)
  saveHolder(found.id, { keyHosts })
  return keyHosts[name] ?? []
}

/**
 * Which of an app's keys are secret, where each may go, which may stay empty and which fill a body (`FetchScope`). A
 * key counts as plain only when the holder's manifest says so and its value is a plain one (or, optional, it has none).
 */
export function keyRules(found: AppHolder | undefined, manifest: AppManifest | undefined): Required<Pick<FetchScope, 'secret' | 'hosts' | 'optional' | 'inBody'>> {
  const def = (name: string) => manifest?.keys?.find((k) => k.name === name)
  return {
    secret: (name) => {
      const d = def(name)
      return !(d && !isSecretKey(d) && (found?.keyValues?.[name] !== undefined || (isOptionalKey(d) && savedKey(found, name) === undefined)))
    },
    hosts: (name) => (found ? keyHostsOf(found, manifest, name) : []),
    optional: (name) => {
      const d = def(name)
      return !!d && fillsEmpty(d)
    },
    inBody: (name) => !!def(name)?.inBody
  }
}

/** A holder's keys with their rules, read again at each use. */
function scopeOf(found: () => AppHolder | undefined): FetchScope {
  const rules = () => {
    const current = found()
    return keyRules(current, current && holderManifest(current.id))
  }
  return {
    key: (name) => savedKey(found(), name),
    secret: (name) => rules().secret(name),
    hosts: (name) => rules().hosts(name),
    optional: (name) => rules().optional(name),
    inBody: (name) => rules().inBody(name)
  }
}

/**
 * Whose keys an app's requests use: its installation's; a preview's, the installation made from it, else its own.
 * Resolved at each request, so a key entered (or an Install) after the app loaded counts at once.
 */
export const fetchScope = (source: AppSource): FetchScope => ({ ...scopeOf(() => sourceHolder(source)), account: (id) => accountScope(source, id) })

/**
 * The keys of one of a source's accounts (SDK 1.6, `mailConnection`'s `account`), with its own frozen hosts: none left
 * out = the first one (`1`, else the first added), `1` = the installation's flat keys; undefined for an account it does
 * not have.
 */
function accountScope(source: AppSource, account: string | undefined): FetchScope | undefined {
  const found = sourceHolder(source)
  if (!found) return undefined
  const id = account ?? holderAccounts(found)[0]?.id
  if (id === undefined || isFirstAccount(id)) return scopeOf(() => sourceHolder(source))
  const owner = found.installation
  if (!owner?.accounts?.some((a) => a.id === id)) return undefined
  const holderId = accountHolderId(owner.id, id)
  return scopeOf(() => holder(holderId))
}

/** A holder's own keys, for its servers' headers (a holder id names exactly whose). */
export const holderScope = (holderId: string): FetchScope => scopeOf(() => holder(holderId))

/** The keys a holder has, by name. */
export const appKeys = (holderId: string): string[] => {
  const found = holder(holderId)
  return (found?.keys ?? []).filter((name) => savedKey(found, name))
}

// ---- the POC's previews ------------------------------------------------------------------------

const adoptedPreviews = new Set<string>()
/** The POC's database of a preview (and its server's files), copied into its data folder the first time. */
function adoptLegacyPreviewData({ sessionId, artifactId }: Extract<AppSource, { kind: 'artifact' }>, to: string) {
  if (adoptedPreviews.has(to)) return
  adoptedPreviews.add(to)
  if (existsSync(join(to, DB_FILE))) return
  const from = join(userData(), 'inbox-view-data', `${sessionId}--${artifactId}`.replace(/[^\w.-]/g, '_'))
  const files = ['', '-wal', '-shm'].map((suffix) => [`${from}.sqlite${suffix}`, join(to, `${DB_FILE}${suffix}`)] as const)
  const folder = `${from}-files`
  if (!existsSync(files[0][0]) && !existsSync(folder)) return
  mkdirSync(to, { recursive: true })
  for (const [src, dest] of files) if (existsSync(src)) cpSync(src, dest)
  if (existsSync(folder)) cpSync(folder, join(to, 'files'), { recursive: true })
}


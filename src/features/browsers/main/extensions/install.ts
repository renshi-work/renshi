import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative } from 'node:path'
import { IS_MAC, IS_WINDOWS } from '../../../../shared/core/platform'
import type { WebContents } from 'electron'
import type { BrowserId } from '../../../../shared/core/ids'
import {
  identityPartition,
  storeExtensionId,
  type ExtensionConsent,
  type ExtensionFrom,
  type ExtensionId,
  type ExtensionProgress,
  type ExtensionView,
  type IdentityExtension,
  type PreparedExtension
} from '../../shared'
import { removeWords } from '../../shared/extension-copy'
import { CrxError, download, DownloadError, extensionIdOfKey, extensionIdOfPath, readCrx3, storeCrxUrl, unzipInto } from './crx'
import {
  accessOf,
  CHROME_VERSION,
  describeManifest,
  factsOf,
  grantedOf,
  ManifestError,
  newAccess,
  readManifest,
  readManifestNow,
  refusalOf,
  type Access,
  type ExtensionFacts,
  type Manifest
} from './manifest'
import type { ExtensionParts } from './parts'
import {
  isStoreUrl,
  privateStorePage,
  STORE_REFUSED,
  storeExtensionInfo,
  storeIcon,
  WebStore,
  type ManagementChannel,
  type StoreAnswer,
  type StoreElectron,
  type StoreInstallDetails
} from './store'
import type { ExtensionsHost } from './types'
import { compareVersions, findUpdates, storeOverride, UpdateSchedule } from './updates'

/** The installer's calls on Electron (`install-electron.ts`; fakes in the tests). */
export interface InstallerElectron extends StoreElectron {
  /** `app.isPackaged`: a packaged build never takes `RENSHI_EXTENSION_STORE`. */
  readonly packaged: boolean
  /** Drops what an extension kept in a partition: its origin's storage and its `chrome.storage`. */
  clearExtensionData(partition: string, id: ExtensionId): Promise<void>
}

/** What the installer is given besides the host (defaults: the app's; the tests' fakes). */
export interface InstallerOptions {
  electron?: InstallerElectron | (() => Promise<InstallerElectron>)
  fetch?: typeof fetch
  chromeVersion?: string
  now?: () => number
  /** Another update service than Google's (`storeOverride`). */
  storeOrigin?: string
}

type AddedFrom = 'store_page' | 'store_link' | 'unpacked'

/** An extension read and waiting for the user's answer (a `prepare`, the store's button, a review): by its token. */
interface Pending {
  token: string
  identity: string
  id: ExtensionId
  from: AddedFrom | 'update'
  consent: ExtensionConsent
  /** What the consent showed it may do: what is added may not ask for more. */
  granted: string[]
  /** Unpacked: the user's folder. Store: the checked, unpacked download (staging), once there. Update: its version folder. */
  folder?: string
  browserId?: BrowserId
  /** The store's button waits for this answer. */
  answer?: (answer: StoreAnswer) => void
  /** A download in progress (prepare or install): `cancel` aborts it. */
  abort?: AbortController
  installing?: boolean
  /** A row was shown for it (`progress` events sent): a cancel says `canceled`. */
  shown?: boolean
}

class Canceled extends Error {
  constructor() {
    super('Adding was canceled.')
  }
}

const IDENTITY_FOLDER = /^[\w-]+$/
/** Removing files another process may hold a moment (Windows): Node retries EBUSY, EPERM, ENOTEMPTY. */
const RM_RETRY = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 } as const
const STAGING = '.staging'
/** Each data folder's sweep of the staging folders a launch left mid-download, once per launch: staging waits for it, or it could remove a download being unpacked. */
const sweeps = new Map<string, Promise<void>>()

/** The folder as messages name it: the home folder as "~". */
function shown(path: string): string {
  const home = homedir()
  return path === home ? '~' : path.startsWith(home + '/') || path.startsWith(home + '\\') ? `~${path.slice(home.length)}` : path
}

/** "dark-reader" in a store link → "Dark Reader": what the row says while the download runs, before the manifest is read. */
function nameFromLink(link: string): string {
  const slug = /\/detail\/([^/?#]+)\/[a-p]{32}/.exec(link)?.[1]
  if (!slug) return 'Extension'
  let text = slug
  try {
    text = decodeURIComponent(slug)
  } catch {
    // keep the slug as it is
  }
  return text
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 60)
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * Wave 1, task B (docs/architecture/browser-extensions-plan.md): an identity's extensions on disk and in settings.
 * Reads one before it is added (a store link downloaded as a CRX3, checked and unpacked; a folder read), asks through
 * the window (`consent`, or the caller of `prepare`), adds it (`extension.save`), updates store ones silently but one
 * that asks for more (it waits, off), reloads unpacked ones, removes them with their data. Sets the Chrome Web Store up
 * on identity partitions (its own "Add to Chrome", through electron-chrome-web-store) and Private ones (6b).
 */
export class ExtensionInstaller {
  private pending = new Map<string, Pending>()
  /** Why an extension failed to load (the runtime's error), by `identity/id`. */
  private failures = new Map<string, string>()
  /** Updates running, by `identity/id`: a removal waits for its own, a deleted identity's folder for all of its. */
  private updating = new Map<string, Promise<unknown>>()
  /** Unpacked ones being held off (`holdOff`), by `identity/id`. */
  private holding = new Set<string>()
  private store: WebStore
  /** The tabs in a browser a chat controls (webContents ids): the store refuses them. */
  private controlledTabs = new Set<number>()
  /** The tabs whose store page's "Remove from Chrome" is being asked now. */
  private removing = new Set<number>()
  /** The Private partitions whose tabs are watched for the store's pages. */
  private privateWatched = new Set<string>()
  private updates: UpdateSchedule
  private electronReady: Promise<InstallerElectron> | null = null
  private electronLoaded: InstallerElectron | null = null
  private fetch: typeof fetch
  private chromeVersion: string
  private now: () => number
  /** Undefined: decided once Electron is there (`origin`); a packaged build never takes the variable. */
  private storeOrigin: string | null | undefined

  constructor(
    private host: ExtensionsHost,
    private parts: ExtensionParts,
    options: InstallerOptions = {}
  ) {
    this.fetch = options.fetch ?? ((...args) => fetch(...args))
    this.chromeVersion = options.chromeVersion ?? process.versions.chrome ?? '156.0.0.0'
    this.now = options.now ?? Date.now
    this.storeOrigin = options.storeOrigin
    const electron = options.electron
    if (electron && typeof electron === 'object') this.electronLoaded = electron
    else {
      this.loadElectron = electron ?? (() => import('./install-electron').then((m) => m.installerElectron()))
      // In the app, loaded now: the store's library is ready before the first browser, and registers its preload at once.
      if (electron || process.versions.electron) void this.electronApi().catch(() => {})
    }
    this.store = new WebStore(() => this.electronLoaded ?? this.electronApi())
    this.updates = new UpdateSchedule((identity) => this.checkUpdates(identity).then(() => {}, () => {}))
    // Staging folders of a launch that ended mid-download: dropped once per launch.
    if (!sweeps.has(host.folder)) sweeps.set(host.folder, rm(join(host.folder, STAGING), { recursive: true, force: true }).catch(() => {}))
  }

  private loadElectron: () => Promise<InstallerElectron> = () => Promise.reject(new Error('No Electron here.'))

  /** Google's update service (undefined), or the try checks' loopback store, never in a packaged build. */
  private async origin(): Promise<string | undefined> {
    if (this.storeOrigin === undefined) {
      const electron = await this.electronApi().catch(() => null)
      this.storeOrigin = storeOverride(process.env.RENSHI_EXTENSION_STORE, electron?.packaged ?? true) ?? null
    }
    return this.storeOrigin ?? undefined
  }

  private electronApi(): Promise<InstallerElectron> {
    if (this.electronLoaded) return Promise.resolve(this.electronLoaded)
    this.electronReady ??= this.loadElectron().then((loaded) => (this.electronLoaded = loaded))
    return this.electronReady
  }

  // ---- reading ------------------------------------------------------------------------------------------------------

  private identityOf(identity: string) {
    const found = this.host.settings().browserIdentities.find((i) => i.id === identity)
    if (!found) throw new Error('That browser identity no longer exists.')
    return found
  }

  private hasIdentity(identity: string): boolean {
    return this.host.settings().browserIdentities.some((i) => i.id === identity)
  }

  private recordOf(identity: string, id: ExtensionId): IdentityExtension | undefined {
    return this.host.settings().browserIdentities.find((i) => i.id === identity)?.extensions?.find((e) => e.id === id)
  }

  /** `<data>/browser-extensions/<identity>`: never a path outside the folder, whatever the id. */
  private identityFolder(identity: string): string {
    if (!IDENTITY_FOLDER.test(identity)) throw new Error('That browser identity no longer exists.')
    return join(this.host.folder, identity)
  }

  private versionFolder(identity: string, id: ExtensionId, version: string): string {
    if (!/^[a-p]{32}$/.test(id) || !CHROME_VERSION.test(version)) throw new Error('That extension’s version cannot be stored.')
    return join(this.identityFolder(identity), id, version)
  }

  /** Where an added extension's files are: its version folder, or the user's own (unpacked). */
  private folderOf(identity: string, extension: IdentityExtension): string {
    return extension.source.kind === 'unpacked' ? extension.source.path : this.versionFolder(identity, extension.id, extension.version)
  }

  /** What its files say; an unpacked folder's without `known.ts`' words (its `key` may claim any store id). */
  private async factsAt(id: ExtensionId, folder: string, source: 'store' | 'unpacked', named = shown(folder)): Promise<ExtensionFacts> {
    return factsOf(id, folder, await readManifest(folder, named), { unpacked: source === 'unpacked' })
  }

  /** The project (by name) or session whose folder holds `folder`: agents working there could change the extension. */
  private workFolderOf(folder: string): string | undefined {
    const inside = (root: string) => {
      const rel = relative(root, folder)
      return !rel.startsWith('..') && !isAbsolute(rel)
    }
    // `folder` is a real path: a project's may go through a link (macOS's /var, /tmp).
    const within = (root: string) => {
      if (inside(root)) return true
      try {
        return inside(realpathSync(root))
      } catch {
        return false
      }
    }
    const project = Object.keys(this.host.settings().projects).find((path) => isAbsolute(path) && within(path))
    if (project) return basename(project)
    if (folder.split(/[\\/]/).includes('.renshi') || within(join(homedir(), 'renshi'))) return 'a session’s folder'
    return undefined
  }

  /** The identity's extensions for Settings: the records, with what their files say. */
  async list(identity: string): Promise<ExtensionView[]> {
    const name = this.identityOf(identity).name
    const extensions = this.identityOf(identity).extensions ?? []
    return Promise.all(
      extensions.map(async (record): Promise<ExtensionView> => {
        const { granted, ...rest } = record
        const status = record.pendingUpdate ? 'update-waits' : record.off ? 'off' : 'on'
        let facts: ExtensionFacts
        try {
          const folder = this.folderOf(identity, record)
          facts = await this.factsAt(record.id, folder, record.source.kind)
        } catch {
          const error =
            record.source.kind === 'unpacked'
              ? `Its folder ${shown(record.source.path)} is gone or has no manifest.json.`
              : 'Its files are gone. Remove it and add it again.'
          return { ...rest, status: 'missing', error, can: accessOf(granted, name).map((a) => a.line), gaps: [], popup: false, options: false }
        }
        const failure = this.failures.get(`${identity}/${record.id}`)
        return {
          ...rest,
          ...(facts.icon && { icon: facts.icon }),
          ...(facts.description && { description: facts.description }),
          status: failure && status === 'on' ? 'failed' : status,
          ...(failure && status === 'on' && { error: failure }),
          can: accessOf(granted, name).map((a) => a.line),
          gaps: facts.gaps,
          popup: facts.popup,
          options: !!facts.options
        }
      })
    )
  }

  /** Its icon from its manifest (a data URL), for the toolbar's menu while it is not loaded (off); undefined: none. */
  async icon(identity: string, id: ExtensionId): Promise<string | undefined> {
    const record = this.recordOf(identity, id)
    if (!record) return undefined
    return (await this.factsAt(id, this.folderOf(identity, record), record.source.kind)).icon
  }

  /** Its options page's address from its manifest (before it is loaded this launch), or null when it has none. */
  async optionsUrl(identity: string, id: ExtensionId): Promise<string | null> {
    const record = this.recordOf(identity, id)
    if (!record) throw new Error('That extension is no longer on this identity.')
    if (record.off || record.pendingUpdate) throw new Error(`${record.name} is turned off.`)
    const facts = await this.factsAt(id, this.folderOf(identity, record), record.source.kind)
    return facts.options ? `chrome-extension://${id}/${facts.options.replace(/^\//, '')}` : null
  }

  /**
   * The folders the runtime loads for the identity (at launch, on every settings change, Reload): its extensions neither
   * off nor waiting for a review, whose files are there. An unpacked folder is read each time: asking for more than
   * `granted` (its files changed), it is left out and held off for a review (`holdOff`); unreadable, left out.
   */
  loadable(identity: string): { id: ExtensionId; path: string }[] {
    const found = this.host.settings().browserIdentities.find((i) => i.id === identity)
    return (found?.extensions ?? []).flatMap((e) => {
      if (e.off || e.pendingUpdate) return []
      try {
        const path = this.folderOf(identity, e)
        if (!existsSync(join(path, 'manifest.json'))) return []
        if (e.source.kind === 'unpacked') {
          const manifest = readManifestNow(path)
          if (!manifest) return []
          const asks = newAccess(e.granted, grantedOf(manifest), found!.name)
          if (asks.length) {
            this.holdOff(identity, e.id, typeof manifest.version === 'string' ? manifest.version : e.version, asks)
            return []
          }
        }
        return [{ id: e.id, path }]
      } catch {
        return []
      }
    })
  }

  /**
   * An unpacked folder that now asks for more than `granted`: off with `pendingUpdate`, as a store update that asks for
   * more, until `review` + `install`. Saved a turn later (`loadable` is read inside the runtime's own settings change).
   */
  private holdOff(identity: string, id: ExtensionId, version: string, asks: Access[]) {
    const key = `${identity}/${id}`
    if (this.holding.has(key)) return
    this.holding.add(key)
    queueMicrotask(() => {
      this.holding.delete(key)
      const record = this.recordOf(identity, id)
      if (!record || record.pendingUpdate || record.source.kind !== 'unpacked') return
      try {
        this.host.apply({ type: 'extension.save', identity, extension: { ...record, off: true, pendingUpdate: { version, asks: asks.map((a) => a.ask) } } })
      } catch {
        return
      }
      this.host.emit.changed({ identity })
    })
  }

  /** The runtime says how loading one went (`error` undefined: it loaded): Settings shows `failed` with the error. */
  loaded(identity: string, id: ExtensionId, error?: string) {
    const key = `${identity}/${id}`
    if ((error ?? null) === (this.failures.get(key) ?? null)) return
    if (error) this.failures.set(key, error)
    else this.failures.delete(key)
    this.host.emit.changed({ identity })
  }

  /** Loads one through the runtime, its failure remembered for Settings. Throws it. */
  private async load(identity: string, id: ExtensionId, options: { again?: boolean } = {}) {
    try {
      await this.parts.runtime.load(identity, id, options)
      this.loaded(identity, id)
    } catch (err) {
      this.loaded(identity, id, message(err))
      throw err
    }
  }

  /** `folder`: an unpacked one's (the consent names it, and warns when agents work there). */
  private consentOf(
    identity: string,
    id: ExtensionId,
    source: 'store' | 'unpacked',
    facts: ExtensionFacts,
    more: { can?: string[]; folder?: string } = {}
  ): ExtensionConsent {
    const found = this.identityOf(identity)
    const workFolder = more.folder && this.workFolderOf(more.folder)
    return {
      identity: { id: found.id, name: found.name },
      projects: this.host.projectNames(identity),
      extension: { id, name: facts.name, version: facts.version, source, ...(facts.icon && { icon: facts.icon }), ...(more.folder && { folder: shown(more.folder) }) },
      ...(workFolder && { workFolder }),
      can: more.can ?? accessOf(facts.granted, found.name).map((a) => a.line),
      gaps: facts.gaps,
      support: facts.support,
      ...(facts.refused && { refused: facts.refused })
    }
  }

  private progress(pending: Pending, name: string, phase: DistributiveOmit<ExtensionProgress, 'token' | 'identity' | 'id' | 'name' | 'browserId'>) {
    pending.shown = true
    this.host.emit.progress({
      token: pending.token,
      identity: pending.identity,
      id: pending.id,
      name,
      ...(pending.browserId && { browserId: pending.browserId }),
      ...phase
    } as ExtensionProgress)
  }

  // ---- adding -------------------------------------------------------------------------------------------------------

  /**
   * Reads an extension before anything is added: a store link is downloaded (its row shows the bytes), checked and
   * unpacked into a staging folder; a folder (none: the OS's picker, null when cancelled) is read where it is.
   */
  async prepare(identity: string, from: ExtensionFrom): Promise<PreparedExtension | null> {
    const found = this.identityOf(identity)
    this.identityFolder(identity)
    const already = (id: ExtensionId) => {
      const record = this.recordOf(identity, id)
      if (record) throw new Error(`${record.name} is already on ${found.name}.`)
    }
    const token = randomUUID()
    if (from.kind === 'store') {
      const id = storeExtensionId(from.link)
      if (!id) throw new Error('That is not a Chrome Web Store link. Copy the address of the extension’s page in the store.')
      already(id)
      const pending: Pending = { token, identity, id, from: 'store_link', consent: undefined as unknown as ExtensionConsent, granted: [] }
      this.pending.set(token, pending)
      try {
        const facts = await this.fetchInto(pending, nameFromLink(from.link))
        pending.consent = this.consentOf(identity, id, 'store', facts)
        pending.granted = facts.granted
        if (facts.refused) this.track('store_link', null, true)
        return { token, consent: pending.consent }
      } catch (err) {
        await this.drop(pending)
        if (pending.shown) this.progress(pending, nameFromLink(from.link), { phase: 'canceled' })
        if (err instanceof Canceled) return null
        this.track('store_link', err)
        throw err
      }
    }
    const picked = from.path ?? (await this.host.pickFolder())
    if (!picked) return null
    let folder: string
    try {
      folder = await realpath(picked)
    } catch {
      throw new Error(`${shown(picked)} is not there.`)
    }
    const manifest = await readManifest(folder, shown(folder))
    const id = this.unpackedId(folder, manifest)
    already(id)
    const facts = await factsOf(id, folder, manifest, { unpacked: true })
    const consent = this.consentOf(identity, id, 'unpacked', facts, { folder })
    if (facts.refused) this.track('unpacked', null, true)
    this.pending.set(token, { token, identity, id, from: 'unpacked', consent, granted: facts.granted, folder })
    return { token, consent }
  }

  /** An unpacked folder's id: from its manifest's `key`, else Chrome's id of its path. */
  private unpackedId(folder: string, manifest: Manifest): ExtensionId {
    const key = typeof manifest.key === 'string' ? manifest.key.replace(/\s+/g, '') : ''
    if (key) {
      const der = Buffer.from(key, 'base64')
      if (der.length) return extensionIdOfKey(der)
    }
    return extensionIdOfPath(folder, IS_WINDOWS)
  }

  /**
   * Downloads the store extension, checks it and unpacks it into a fresh staging folder (`pending.folder`), its row
   * showing the bytes (`name` until its manifest is read). The manifest gets the CRX's key, so Electron gives it its
   * store id.
   */
  private async fetchInto(pending: Pending, name: string): Promise<ExtensionFacts> {
    const abort = new AbortController()
    pending.abort = abort
    try {
      this.progress(pending, name, { phase: 'adding' })
      const data = await download(this.fetch, storeCrxUrl(pending.id, this.chromeVersion, await this.origin()), {
        signal: abort.signal,
        progress: (received, total) => this.progress(pending, name, { phase: 'adding', received, ...(total && { total }) })
      })
      const crx = readCrx3(data, pending.id)
      const staging = join(this.host.folder, STAGING, randomUUID())
      pending.folder = staging
      await sweeps.get(this.host.folder)
      await unzipInto(crx.zip, staging)
      if (abort.signal.aborted) throw new Canceled()
      const manifest = await readManifest(staging, 'the download')
      manifest.key = crx.publicKey.toString('base64')
      await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2))
      return await factsOf(pending.id, staging, manifest)
    } catch (err) {
      if (abort.signal.aborted) throw new Canceled()
      throw err
    } finally {
      pending.abort = undefined
    }
  }

  /** Drops a pending's staging folder (never an unpacked one's, never an added version's). */
  private async drop(pending: Pending) {
    if (pending.folder && pending.from !== 'unpacked' && pending.from !== 'update') {
      const folder = pending.folder
      pending.folder = undefined
      await rm(folder, { recursive: true, force: true }).catch(() => {})
    }
  }

  private track(from: AddedFrom, err: unknown, refused = false) {
    const reason = refused ? 'refused' : err instanceof DownloadError ? 'network' : err instanceof CrxError || err instanceof ManifestError ? 'invalid' : 'other'
    this.host.track('extension_add_failed', { from, reason })
  }

  /**
   * The user said yes: adds the prepared extension. A store one not downloaded yet (the store's button) is downloaded
   * now, its row showing the bytes. Any failure: `failed`, staging dropped, nothing saved (Try again: `install` again).
   * `asked`: an agent asked for it (`request_browser_extension`).
   */
  async install(token: string, options: { agents?: boolean; asked?: boolean } = {}): Promise<void> {
    const pending = this.pending.get(token)
    if (!pending) throw new Error('That extension is no longer waiting to be added.')
    if (pending.installing) return
    if (pending.consent.refused) throw new Error(pending.consent.refused)
    if (pending.from === 'update') return this.takeUpdate(pending)
    pending.installing = true
    const from = pending.from
    const name = pending.consent.extension.name
    try {
      const record = await this.add(pending, options)
      this.pending.delete(token)
      this.progress(pending, record.name, { phase: 'added', popup: !!record.pinned, ...this.noteOf(pending) })
      this.host.track('extension_added', {
        from,
        asked: !!options.asked,
        agents: !!options.agents,
        support: pending.consent.support === 'none' ? 'most-missing' : pending.consent.support
      })
      this.host.emit.changed({ identity: pending.identity })
      pending.answer?.({ action: 'allow' })
    } catch (err) {
      await this.drop(pending)
      this.notes.delete(token)
      pending.installing = false
      pending.answer?.({ action: 'deny' })
      pending.answer = undefined
      if (err instanceof Canceled) {
        this.pending.delete(token)
        this.progress(pending, name, { phase: 'canceled' })
        throw err
      }
      const retry = !(err instanceof CrxError || err instanceof ManifestError)
      if (!retry) this.pending.delete(token)
      this.progress(pending, name, { phase: 'failed', message: message(err), retry })
      this.track(from, err)
      throw err
    }
  }

  private notes = new Map<string, string>()

  private noteOf(pending: Pending): { note?: string } {
    const note = this.notes.get(pending.token)
    this.notes.delete(pending.token)
    return note ? { note } : {}
  }

  /** Files in place, the record saved, the extension loaded; undone when loading fails. */
  private async add(pending: Pending, options: { agents?: boolean }): Promise<IdentityExtension> {
    const { identity, id } = pending
    const identityName = this.identityOf(identity).name
    const existing = this.recordOf(identity, id)
    if (existing) throw new Error(`${existing.name} is already on ${identityName}.`)
    let facts: ExtensionFacts
    let folder: string
    if (pending.from === 'unpacked') {
      folder = pending.folder!
      facts = await this.factsAt(id, folder, 'unpacked')
    } else {
      if (!pending.folder) await this.fetchInto(pending, pending.consent.extension.name)
      const staged = pending.folder!
      facts = await factsOf(id, staged, await readManifest(staged, 'the download'))
      folder = this.versionFolder(identity, id, facts.version)
    }
    if (facts.refused) throw new ManifestError(facts.refused)
    if (newAccess(pending.granted, facts.granted, identityName).length)
      throw new ManifestError(`${facts.name} now asks for more than it showed. Nothing was added: add it again to see what.`)
    // The identity may have been deleted during the download: nothing goes back into its folder.
    this.identityOf(identity)
    if (pending.from !== 'unpacked') {
      await rm(folder, { recursive: true, force: true })
      await mkdir(join(folder, '..'), { recursive: true })
      await rename(pending.folder!, folder)
      pending.folder = undefined
    }
    if (facts.note) this.notes.set(pending.token, facts.note)
    const record: IdentityExtension = {
      id,
      name: facts.name,
      version: facts.version,
      source: pending.from === 'unpacked' ? { kind: 'unpacked', path: folder } : { kind: 'store' },
      addedAt: this.now(),
      ...(facts.popup && { pinned: true as const }),
      ...(options.agents && { agents: true as const }),
      granted: facts.granted
    }
    try {
      this.host.apply({ type: 'extension.save', identity, extension: record })
      await this.load(identity, id)
    } catch (err) {
      try {
        this.host.apply({ type: 'extension.remove', identity, id })
      } catch {
        // the identity is gone: nothing to undo in settings
      }
      if (pending.from !== 'unpacked')
        await rm(this.hasIdentity(identity) ? join(this.identityFolder(identity), id) : this.identityFolder(identity), RM_RETRY).catch(() => {})
      this.failures.delete(`${identity}/${id}`)
      throw err
    }
    return record
  }

  /** The user said no, or stopped an adding in progress (the download too). */
  async cancel(token: string): Promise<void> {
    const pending = this.pending.get(token)
    if (!pending) return
    if (pending.abort) {
      // The download stops; `prepare` / `install` drop it and say `canceled`.
      pending.abort.abort(new Canceled())
      return
    }
    if (pending.installing) return
    this.pending.delete(token)
    pending.answer?.({ action: 'deny' })
    await this.drop(pending)
    if (pending.shown) this.progress(pending, pending.consent?.extension.name ?? 'Extension', { phase: 'canceled' })
  }

  // ---- the store's button ------------------------------------------------------------------------------------------

  /**
   * The Chrome Web Store's own "Add to Chrome" on an identity's partition, before any of its pages loads: it asks the
   * window (`consent`); its `chrome.management` is Renshi's (`storeManagement`). The identity's store extensions are
   * checked for updates from then on.
   */
  setUpStore(identity: string, partition: string): Promise<void> {
    let folder: string
    try {
      folder = this.identityFolder(identity)
    } catch {
      return Promise.resolve()
    }
    this.updates.start(identity)
    return this.store.setUp(partition, folder, (details) => this.storeButton(identity, details), {
      controlled: (wc) => this.controlledTabs.has(wc.id),
      management: (channel, event, args) => this.storeManagement(identity, channel, event.sender, args)
    })
  }

  /**
   * A Private browser's tabs are made: no store library there (a Private partition gets none). Its tabs on a store
   * extension's page tell the window (`privateStore`, 6b: the row opens the page on an identity).
   */
  watchPrivateStore(partition: string) {
    if (this.privateWatched.has(partition)) return
    this.privateWatched.add(partition)
    const told = new WeakMap<WebContents, string>()
    void this.electronApi().then(
      (electron) =>
        electron.watchPages(partition, (wc, url) => {
          const page = privateStorePage(url)
          if (!page || told.get(wc) === page) return
          told.set(wc, page)
          const browserId = this.host.browserOf(wc)
          if (browserId) this.host.emit.privateStore({ browserId, url: page })
        }),
      () => {}
    )
  }

  /** A tab is now in a browser a chat controls, or no longer (`TabExtensions.controlled`): the store refuses it. */
  tabControlled(wc: WebContents, on: boolean) {
    if (on) this.controlledTabs.add(wc.id)
    else this.controlledTabs.delete(wc.id)
  }

  private async browserOfFrame(details: StoreInstallDetails): Promise<{ browserId: BrowserId; wc: WebContents } | null> {
    const electron = await this.electronApi()
    const wc = electron.contentsOf(details.frame)
    const browserId = wc ? this.host.browserOf(wc) : null
    return wc && browserId ? { browserId, wc } : null
  }

  /**
   * "Add to Chrome" pressed on the identity: the consent in that browser, then our own download (`install`), then
   * `allow`. Refused from a browser a chat controls (its agent may have pressed it) and from anything but the store's
   * page. One question per browser: a newer one replaces the one still waiting (denied).
   */
  private async storeButton(identity: string, details: StoreInstallDetails): Promise<StoreAnswer> {
    const tab = await this.browserOfFrame(details)
    const found = this.host.settings().browserIdentities.find((i) => i.id === identity)
    if (!tab || !found || !/^[a-p]{32}$/.test(details.id) || !isStoreUrl(details.frame.url)) return { action: 'deny' }
    if (this.controlledTabs.has(tab.wc.id)) return { action: 'deny' }
    const { browserId } = tab
    const manifest = details.manifest as Manifest
    const facts = describeManifest(details.id, manifest, {
      name: details.localizedName || (typeof manifest.name === 'string' ? manifest.name : undefined),
      icon: storeIcon(details)
    })
    const token = randomUUID()
    const pending: Pending = {
      token,
      identity,
      id: details.id,
      from: 'store_page',
      consent: this.consentOf(identity, details.id, 'store', facts),
      granted: facts.granted,
      browserId
    }
    const existing = this.recordOf(identity, details.id)
    if (existing) {
      this.progress(pending, existing.name, { phase: 'failed', message: `${existing.name} is already on ${found.name}.`, retry: false })
      return { action: 'deny' }
    }
    if (refusalOf(manifest)) this.track('store_page', null, true)
    for (const [earlier, waiting] of this.pending)
      if (waiting.from === 'store_page' && waiting.browserId === browserId && waiting.answer && !waiting.installing && !waiting.abort) {
        this.pending.delete(earlier)
        waiting.answer({ action: 'deny' })
      }
    const answer = new Promise<StoreAnswer>((resolve) => (pending.answer = resolve))
    this.pending.set(token, pending)
    this.host.emit.consent({ browserId, prepared: { token, consent: pending.consent } })
    return answer
  }

  /**
   * The store page's `chrome.management` (the library's never runs: `store.ts`), from the store's exact origin on the
   * identity's partition. In a browser a chat controls: nothing. `getAll`: the identity's store extensions, named and
   * on or off, nothing more. `setEnabled`: refused. `uninstall` ("Remove from Chrome"): a store extension of the
   * identity, by a well-formed id, removed (`remove`) only once the user says yes; one question per tab.
   */
  private async storeManagement(identity: string, channel: ManagementChannel, wc: WebContents, args: unknown[]): Promise<unknown> {
    const controlled = this.controlledTabs.has(wc.id)
    const stored = () => (this.host.settings().browserIdentities.find((i) => i.id === identity)?.extensions ?? []).filter((e) => e.source.kind === 'store')
    switch (channel) {
      case 'chrome.management.getAll':
        return controlled ? [] : stored().map((e) => storeExtensionInfo(e))
      case 'chrome.management.setEnabled':
        return false
      case 'chrome.management.uninstall': {
        const id = args[0]
        if (controlled) return STORE_REFUSED
        if (typeof id !== 'string' || !/^[a-p]{32}$/.test(id)) return 'invalid_id'
        const record = stored().find((e) => e.id === id)
        const found = this.host.settings().browserIdentities.find((i) => i.id === identity)
        if (!record || !found) return 'unknown_error'
        if (this.removing.has(wc.id)) return STORE_REFUSED
        this.removing.add(wc.id)
        try {
          const electron = await this.electronApi()
          const words = removeWords(record, found.name)
          if (!(await electron.confirm(wc, { ...words, button: 'Remove' }))) return STORE_REFUSED
          // Taken over by a chat while the question was open: no.
          if (this.controlledTabs.has(wc.id) || !this.recordOf(identity, id)) return STORE_REFUSED
          await this.remove(identity, id as ExtensionId)
          if (!wc.isDestroyed()) wc.send('chrome.management.onUninstalled', id)
          return 'success'
        } catch (err) {
          console.error('The store page could not remove an extension:', err)
          return 'unknown_error'
        } finally {
          this.removing.delete(wc.id)
        }
      }
    }
  }

  /** The store's questions still waiting for an answer, by browser: a window that shows one asks it (never dropped). */
  consents(): { browserId: BrowserId; prepared: PreparedExtension }[] {
    return [...this.pending.values()]
      .filter((p) => p.from === 'store_page' && p.answer && !p.installing && p.browserId)
      .map((p) => ({ browserId: p.browserId!, prepared: { token: p.token, consent: p.consent } }))
  }

  // ---- removing, reloading ------------------------------------------------------------------------------------------

  /**
   * Removes it from the identity with what it keeps on this computer: unloaded (awaited: its files are let go), its
   * data in the partition, its files (a store one's). A file still held (Windows): the record stays, turned off so the
   * next launch does not open it again, and the error says to try again.
   */
  async remove(identity: string, id: ExtensionId): Promise<void> {
    const record = this.recordOf(identity, id)
    if (!record) return
    const key = `${identity}/${id}`
    await this.updating.get(key)?.catch(() => {})
    await this.parts.runtime.unload(identity, id)
    const electron = await this.electronApi().catch(() => null)
    try {
      await electron?.clearExtensionData(identityPartition(identity), id)
      if (record.source.kind === 'store') await rm(join(this.identityFolder(identity), id), RM_RETRY)
    } catch {
      const now = this.recordOf(identity, id)
      if (now && !now.off) this.host.apply({ type: 'extension.set', identity, id, change: { off: true } })
      this.host.emit.changed({ identity })
      throw new Error(`Some of what ${record.name} keeps on this computer is in use, so it was not removed. It is turned off: remove it again, after restarting Renshi if this comes back.`)
    }
    this.host.apply({ type: 'extension.remove', identity, id })
    this.failures.delete(`${identity}/${id}`)
    for (const [token, pending] of this.pending) if (pending.identity === identity && pending.id === id && pending.from === 'update') this.pending.delete(token)
    this.host.track('extension_removed')
    this.host.emit.changed({ identity })
  }

  /**
   * An unpacked extension's folder read again (name, version, access) and the extension reloaded. Asking for more than
   * the user granted, it is held off as an update that asks for more: unloaded, off, `pendingUpdate`, until reviewed.
   */
  async reload(identity: string, id: ExtensionId): Promise<void> {
    const record = this.recordOf(identity, id)
    if (!record) throw new Error('That extension is no longer on this identity.')
    if (record.source.kind !== 'unpacked') throw new Error('Only an unpacked extension is reloaded from its folder.')
    const folder = record.source.path
    const facts = await this.factsAt(id, folder, 'unpacked')
    if (facts.refused) throw new ManifestError(facts.refused)
    const asks = newAccess(record.granted, facts.granted, this.identityOf(identity).name)
    if (asks.length) {
      await this.parts.runtime.unload(identity, id)
      const now = this.recordOf(identity, id) ?? record
      this.host.apply({
        type: 'extension.save',
        identity,
        extension: { ...now, off: true, pendingUpdate: { version: facts.version, asks: asks.map((a) => a.ask) } }
      })
      this.host.emit.changed({ identity })
      return
    }
    this.host.apply({ type: 'extension.save', identity, extension: { ...record, name: facts.name, version: facts.version, granted: facts.granted } })
    if (!record.off) await this.load(identity, id, { again: true })
    this.host.emit.changed({ identity })
  }

  // ---- updates ------------------------------------------------------------------------------------------------------

  /**
   * Checks the identity's store extensions (or one) for a newer version and takes each found: silently when it asks
   * for nothing new, else it waits for a review, off. What happened to each, by id.
   */
  async checkUpdates(identity: string, only?: ExtensionId): Promise<Map<ExtensionId, 'updated' | 'waits' | Error>> {
    const out = new Map<ExtensionId, 'updated' | 'waits' | Error>()
    const records = (this.host.settings().browserIdentities.find((i) => i.id === identity)?.extensions ?? []).filter(
      (e) => e.source.kind === 'store' && (!only || e.id === only)
    )
    const found = await findUpdates(
      records.map((e) => ({ id: e.id, version: e.pendingUpdate?.version ?? e.version })),
      {
        fetch: this.fetch,
        chromeVersion: this.chromeVersion,
        platform: IS_MAC ? 'mac' : IS_WINDOWS ? 'win' : 'linux',
        arch: process.arch === 'ia32' ? 'x86' : process.arch,
        origin: await this.origin()
      }
    )
    for (const [id] of found) {
      if (!this.hasIdentity(identity)) break
      try {
        out.set(id, await this.update(identity, id))
      } catch (err) {
        out.set(id, err instanceof Error ? err : new Error(String(err)))
      }
    }
    return out
  }

  /** Downloads and takes one update (`checkUpdates` found it). */
  private update(identity: string, id: ExtensionId): Promise<'updated' | 'waits'> {
    const key = `${identity}/${id}`
    if (this.updating.has(key)) return Promise.reject(new Error('It is being updated already.'))
    const running = this.updateNow(identity, id).finally(() => this.updating.delete(key))
    this.updating.set(key, running)
    return running
  }

  private async updateNow(identity: string, id: ExtensionId): Promise<'updated' | 'waits'> {
    const pending: Pending = { token: randomUUID(), identity, id, from: 'update', consent: undefined as unknown as ExtensionConsent, granted: [] }
    const staging = join(this.host.folder, STAGING, pending.token)
    try {
      const crx = readCrx3(await download(this.fetch, storeCrxUrl(id, this.chromeVersion, await this.origin())), id)
      await sweeps.get(this.host.folder)
      await unzipInto(crx.zip, staging)
      const manifest = await readManifest(staging, 'the download')
      manifest.key = crx.publicKey.toString('base64')
      await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2))
      const facts = await factsOf(id, staging, manifest)
      if (facts.refused) throw new ManifestError(facts.refused)
      const before = this.recordOf(identity, id)
      if (!before || compareVersions(before.pendingUpdate?.version ?? before.version, facts.version) >= 0) throw new Error('Nothing newer to take.')
      const target = this.versionFolder(identity, id, facts.version)
      await rm(target, { recursive: true, force: true })
      // Removed, or its identity deleted, during the download: its folder is not made again.
      if (!this.recordOf(identity, id)) throw new Error('It was removed meanwhile.')
      await rename(staging, target)
      // Settings may have moved during the download: the record as it is now.
      const record = this.recordOf(identity, id)
      if (!record) {
        await rm(target, { recursive: true, force: true })
        throw new Error('It was removed meanwhile.')
      }
      const identityName = this.identityOf(identity).name
      const asks = newAccess(record.granted, facts.granted, identityName)
      const oldFolders = [record.version, record.pendingUpdate?.version].filter((v): v is string => !!v && v !== facts.version)
      const wasOn = !record.off && !record.pendingUpdate
      this.parts.runtime.unload(identity, id)
      if (!asks.length) {
        const { pendingUpdate: _waiting, ...rest } = record
        this.host.apply({ type: 'extension.save', identity, extension: { ...rest, name: facts.name, version: facts.version, granted: facts.granted } })
        if (wasOn) await this.load(identity, id).catch(() => {})
      } else {
        this.host.apply({
          type: 'extension.save',
          identity,
          extension: { ...record, off: true, pendingUpdate: { version: facts.version, asks: asks.map((a) => a.ask) } }
        })
        this.host.track('extension_update', { step: 'waits' })
        // The version it runs stays (off); only an older waiting one goes.
        const running = oldFolders.indexOf(record.version)
        if (running !== -1) oldFolders.splice(running, 1)
      }
      for (const version of oldFolders) await rm(this.versionFolder(identity, id, version), { recursive: true, force: true }).catch(() => {})
      this.host.emit.changed({ identity })
      return asks.length ? 'waits' : 'updated'
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** "Check for an update" (4i): what happened, in a sentence. */
  async checkUpdate(identity: string, id: ExtensionId): Promise<string> {
    const record = this.recordOf(identity, id)
    if (!record) throw new Error('That extension is no longer on this identity.')
    if (record.source.kind === 'unpacked') return `${record.name} is unpacked: Reload reads its folder again.`
    const result = (await this.checkUpdates(identity, id)).get(id)
    const now = this.recordOf(identity, id) ?? record
    if (!result) return `${now.name} is up to date (${now.pendingUpdate?.version ?? now.version}).`
    if (result instanceof Error) throw result
    if (result === 'waits') return `${now.name} ${now.pendingUpdate?.version ?? ''} is ready and asks for more: review it in its row.`.replace('  ', ' ')
    return `${now.name} was updated to ${now.version}.`
  }

  /** The waiting update that asks for more (4k), as the question to answer: `install(token)` takes it and turns it on. */
  async review(identity: string, id: ExtensionId): Promise<PreparedExtension> {
    const record = this.recordOf(identity, id)
    if (!record?.pendingUpdate) throw new Error('No update of that extension is waiting.')
    const unpacked = record.source.kind === 'unpacked' ? record.source.path : undefined
    const folder = unpacked ?? this.versionFolder(identity, id, record.pendingUpdate.version)
    let facts: ExtensionFacts
    try {
      facts = await this.factsAt(id, folder, record.source.kind, unpacked ? shown(folder) : 'the update')
    } catch {
      throw new Error(
        unpacked
          ? `Its folder ${shown(unpacked)} is gone or has no manifest.json.`
          : `${record.name} ${record.pendingUpdate.version} is no longer on this computer: Check for an update again.`
      )
    }
    if (facts.refused) throw new ManifestError(facts.refused)
    const name = this.identityOf(identity).name
    const can = newAccess(record.granted, facts.granted, name).map((a) => a.line)
    const consent: ExtensionConsent = {
      ...this.consentOf(identity, id, record.source.kind, facts, { can, folder: unpacked }),
      update: true,
      ...(record.agents && { agents: true as const })
    }
    const token = randomUUID()
    this.pending.set(token, { token, identity, id, from: 'update', consent, granted: facts.granted, folder })
    return { token, consent }
  }

  /** The reviewed update taken: the new version on, its access granted, the old version's files gone. */
  private async takeUpdate(pending: Pending): Promise<void> {
    const { identity, id } = pending
    const record = this.recordOf(identity, id)
    if (!record?.pendingUpdate) {
      this.pending.delete(pending.token)
      throw new Error('No update of that extension is waiting.')
    }
    pending.installing = true
    try {
      const folder = pending.folder!
      const unpacked = record.source.kind === 'unpacked'
      const facts = await this.factsAt(id, folder, record.source.kind, unpacked ? shown(folder) : 'the update')
      if (facts.refused) throw new ManifestError(facts.refused)
      if (newAccess(pending.granted, facts.granted, this.identityOf(identity).name).length)
        throw new ManifestError(`${facts.name} now asks for more than it showed.`)
      const { pendingUpdate: _taken, off: _off, ...rest } = record
      this.host.apply({ type: 'extension.save', identity, extension: { ...rest, name: facts.name, version: facts.version, granted: facts.granted } })
      this.pending.delete(pending.token)
      if (!unpacked && record.version !== facts.version)
        await rm(this.versionFolder(identity, id, record.version), { recursive: true, force: true }).catch(() => {})
      this.host.track('extension_update', { step: 'accepted' })
      this.host.emit.changed({ identity })
      await this.load(identity, id, unpacked ? { again: true } : {})
    } finally {
      pending.installing = false
    }
  }

  /** Deleted identities: their extensions' files go (their partition is cleared by `WindowBrowsers`). */
  identitiesGone(ids: string[]) {
    for (const identity of ids) {
      this.updates.stop(identity)
      for (const [token, pending] of this.pending)
        if (pending.identity === identity) {
          this.pending.delete(token)
          pending.abort?.abort(new Canceled())
          pending.answer?.({ action: 'deny' })
          void this.drop(pending)
        }
      for (const key of this.failures.keys()) if (key.startsWith(`${identity}/`)) this.failures.delete(key)
      if (!IDENTITY_FOLDER.test(identity)) continue
      // After its updates still running (each stops before writing into it): none puts a folder back.
      const running = [...this.updating].filter(([key]) => key.startsWith(`${identity}/`)).map(([, update]) => update.catch(() => {}))
      void Promise.all(running).then(() => rm(join(this.host.folder, identity), RM_RETRY)).catch(() => {})
    }
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

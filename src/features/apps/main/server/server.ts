import type { ServerSession } from '@renshi/app-sdk'
import { accountInfos, appKey, type AppHolder, type AppManifest, type AppSettingValues, type AppSource } from '../../shared'
import type { Project } from '../../../../shared/core/projects'
import type { ServerNotifications } from '../../../notifications/main'
import { dirname } from 'node:path'
import { readManifest, type AppBuildResult } from '../build/compile'
import { runPackageScripts } from '../build/packages'
import { dataChanged } from '../data/data'
import { serverHostEntry } from '../electron'
import { AppJobs, type AppCall, type AppJobsHost } from './app-jobs'
import { appFetch, renshiPorts, type FetchScope } from './fetch'
import { openMail } from './mail'
import { mailServers } from './mail-servers'
import { appUses, codeUses, serverTier } from './powers'
import { startServerHost, type HostVariables, type ServerHost, type ServerTier } from './process'
import { TOOL_CALL, type Refusal, type ToolListing, type ToolOutcome } from './remote'

/**
 * An app's server.ts: its exports run in Node, so an app can reach what a page cannot: a database server, the file
 * system, a command line, any npm package. The app calls them as `server.name(...args)` (`@renshi/app`); the arguments and
 * the result cross as JSON. `@renshi/server` gives it Renshi's side: the installation's database, fetch with its keys, the
 * projects.
 *
 * Each running holder's server.ts is a child process of its own (`process.ts`, one per installation or preview), never
 * with Electron nor main's memory; `fetch` and `notifications` come back to main, bound to that holder. Key checks,
 * `describeKeys` and Install's last look run it in a throwaway child (`withFreshServer`): no app code runs in main.
 * An installation's child and a throwaway one get the tier what the code names needs (`powers.ts`). A preview's code
 * (the agent's) runs `confined` until the user allows it all of Node (check_app's question): what its confinement
 * refused is kept here for that question (`previewRefusals`). An app installed from a preview gets what it had.
 */

/** A Renshi session, as server.ts gets it. */
export type { ServerSession }

let listSessions: () => ServerSession[] = () => []
let listProjects: () => Project[] = () => []
/** Where `sessions()` and `projects()` read them (the host, `configureApps`). */
export function setServerLists(sessions: () => ServerSession[], projects: () => Project[]) {
  listSessions = sessions
  listProjects = projects
}

/** What holds an app source's keys now (`appHolder`), for its accounts (`accounts()` of `@renshi/server`). */
let holderOf: (source: AppSource) => AppHolder | undefined = () => undefined
/** Where that is read (the host, `configureApps`). */
export const setServerHolders = (of: typeof holderOf) => (holderOf = of)

/** SDK 1.6: the holder's accounts as server.ts gets them (`accountInfos`: never a secret); none without manifest `accounts`. */
function accountsFor(holder: AppSource | undefined, manifest: Pick<AppManifest, 'accounts' | 'keys'> | undefined) {
  const found = holder && manifest?.accounts ? holderOf(holder) : undefined
  return found ? accountInfos({ ...found, createdAt: found.installation?.createdAt, accounts: found.installation?.accounts }, manifest) : []
}

/** `sessions()` as a server.ts gets it: the folders they work in only for an app that works in sessions (`"session": true`, its host has jobs). */
export const serverSessions = (inSessions: boolean): ServerSession[] =>
  inSessions ? listSessions() : listSessions().map(({ id, title, project }) => ({ id, title, project }))

/** What was chosen of the settings Renshi draws for an app (`settingValues`). */
let settingsOf: (source: AppSource) => AppSettingValues | undefined = () => undefined
/** Where that is read (the host, `configureApps`). */
export const setServerSettings = (of: typeof settingsOf) => (settingsOf = of)

/** The manifest of an app's files; undefined for files that cannot be read. */
function manifestIn(dir: string): AppManifest | undefined {
  try {
    return readManifest(dir)
  } catch {
    return undefined
  }
}

/** The settings changed: a running server.ts reads the new values from now on (`setting()`), not only at its next call. */
export function pushServerLists() {
  for (const { host } of loaded.values()) host.pushLists()
}

/** `notifications` of `@renshi/server`: the notification center's (features/notifications), set by main/index.ts. */
let notificationsOf: (from: AppSource | undefined) => ServerNotifications = () => ({ sync: () => {}, send: () => {} })
export const setServerNotifications = (of: typeof notificationsOf) => (notificationsOf = of)

/** Whether the user let an app's server.ts have all of Node: a preview's Allow (check_app), an installation's `system`. */
let allowedOf: (source: AppSource) => boolean = () => false
/** Where that is read (the host, `configureApps`). */
export const setServerAllowed = (of: typeof allowedOf) => (allowedOf = of)

/** What the jobs of an app's holder need (set by the host, `configureApps`). */
let jobsHostOf: (source: AppSource, data: string) => AppJobsHost = () => {
  throw new Error('The apps feature has no host yet: call configureApps first.')
}
export const setServerJobs = (of: typeof jobsHostOf) => (jobsHostOf = of)

/** The jobs of each holder whose app has `"session": true`, across its process' restarts. */
const jobs = new Map<string, AppJobs>()

function jobsOf(source: AppSource, data: string): AppJobs {
  const key = appKey(source)
  const found = jobs.get(key) ?? new AppJobs(jobsHostOf(source, data))
  jobs.set(key, found)
  return found
}

/** Once no job runs in any of these apps (an update waits for them): act in the same turn, before another starts. */
export async function appJobsEnded(sources: AppSource[]): Promise<void> {
  const of = sources.flatMap((source) => jobs.get(appKey(source)) ?? [])
  while (of.some((found) => found.busy())) await Promise.all(of.map((found) => found.idle()))
}

/** An uninstalled app's, its process stopped: resolves once its jobs ended too. */
export async function forgetJobs(source: AppSource): Promise<void> {
  await appJobsEnded([source])
  jobs.delete(appKey(source))
}

/** What each preview's confinement refused, by its `appKey`, since check_app last asked about it. */
const refusals = new Map<string, Refusal[]>()
const KEPT_REFUSALS = 20

function noteRefusal(source: AppSource, refusal: Refusal) {
  const key = appKey(source)
  const list = refusals.get(key) ?? []
  if (list.length >= KEPT_REFUSALS || list.some((r) => r.power === refusal.power && r.detail === refusal.detail)) return
  refusals.set(key, [...list, refusal])
}

/** A preview the user did not allow (check_app's question): its server.ts and its page run confined. */
export const confinedPreview = (source: AppSource): boolean => source.kind === 'artifact' && !allowedOf(source)

/**
 * What an app page's requests through main (`apps.fetch`) go with: a confined preview's reach nothing of this computer
 * or its network, told for check_app's question as its server.ts's are; any other's `scope` as it is.
 */
export function pageFetchScope(source: AppSource, scope: FetchScope | undefined): FetchScope | undefined {
  if (!confinedPreview(source)) return scope
  return { ...scope, refuseLocal: (where) => noteRefusal(source, { power: 'network', detail: where }) }
}

/** What a preview's server.ts tried that its confinement refused (none once the user allowed it). */
export const previewRefusals = (source: AppSource): Refusal[] => refusals.get(appKey(source)) ?? []
export const forgetRefusals = (source: AppSource) => refusals.delete(appKey(source))

type ServerModule = Record<string, unknown>

const loaded = new Map<string, { code: string; tier: ServerTier; session: boolean; host: ServerHost; exports: Promise<ServerModule> }>()

/**
 * Loads (or reloads, when its code changed) the server module of an app just built, in its holder's server host:
 * the exports, their functions calls into it. What its `fetch` asks goes out with this holder's keys, whatever the
 * child says; its notifications reach this holder's center.
 */
export function loadServer(source: AppSource, data: string, server: NonNullable<AppBuildResult['server']>, scope?: FetchScope): Promise<ServerModule> {
  const key = appKey(source)
  const found = loaded.get(key)
  const how = tierFor(source, server)
  const session = wantsSession(server.dir)
  if (found?.code === server.code && found.tier === how.tier && found.session === session) return found.exports
  void found?.host.stop()
  // Main's view of the database from before the child writes: the pages hear of what it changes (`dataChanged`).
  dataChanged(data)
  const host = hostFor(source, source, data, server, scope, session ? jobsOf(source, data) : undefined)
  const entry = { code: server.code, tier: how.tier, session, host, exports: host.exports() }
  loaded.set(key, entry)
  // One that does not load is not kept: the next call builds and loads it again, as when it threw in main.
  entry.exports.catch(() => {
    if (loaded.get(key) !== entry) return
    loaded.delete(key)
    void host.stop()
  })
  return entry.exports
}

/**
 * Runs a server module afresh in a throwaway child (a key's check, `describeKeys`, Install's last look), with `data` as
 * its data folder: `use` gets its exports, and the child is gone once this settles. Throws what loading it threw.
 * `of`: whose code it is, when it is a holder's (a preview's runs confined unless allowed, as its own child does, its
 * Install and Publish included); none for code from a repository the user is installing or updating (Install is the
 * decision).
 */
export async function withFreshServer<T>(
  data: string,
  server: NonNullable<AppBuildResult['server']>,
  scope: FetchScope | undefined,
  use: (exports: ServerModule, host: ServerHost) => Promise<T>,
  of?: AppSource
): Promise<T> {
  const host = hostFor(of, undefined, data, server, scope)
  try {
    return await use(await host.exports(), host)
  } finally {
    await host.stop()
  }
}

/**
 * What Renshi wrote in an installed app's files about its preview's Allow (`renshi.system`): true, false (installed from a
 * preview the user did not allow), or nothing (an app from a repository, the Marketplace, or installed before).
 */
function markedSystem(dir: string): boolean | undefined {
  try {
    return readManifest(dir).system
  } catch {
    return undefined
  }
}

/** Whether the manifest asks for the sessions its calls come from. */
export function wantsSession(dir: string): boolean {
  try {
    return readManifest(dir).session === true
  } catch {
    return false
  }
}

/** The agent's code, as a preview the user did not allow runs it. */
const asPreview = (server: NonNullable<AppBuildResult['server']>) =>
  ({ tier: 'confined', variables: codeUses(server.code, true).includes('env') ? 'safe' : 'locale', trusted: false, preview: true }) as const

/**
 * How much a server may do, by whose code it is (`source`). A preview's (the agent's): `confined`, its variables a safe
 * few when it reads `process.env`, until the user allowed it (`system`); `renshi.system` in its files counts for nothing.
 * An app installed or updated from a preview gets what that preview had, never more: `renshi.system` false runs it as
 * the preview ran, whatever its code names or its installation says, `renshi.system` true `system`. Any other's (a
 * repository's, the Marketplace's, one installed before: Install was the decision): what its code and packages name
 * (`appUses`) decides, and an installation the user allowed (`AppInstallation.system`) runs `system`; a throwaway child
 * with no holder goes by the code, kept as its preview ran by `renshi.system` false. `trusted`: its packages' install
 * scripts run for it; `preview`: confined as a preview is (nothing of this computer or its network, no unix socket).
 */
export function tierFor(
  source: AppSource | undefined,
  server: NonNullable<AppBuildResult['server']>
): { tier: ServerTier; variables: HostVariables; trusted: boolean; preview: boolean } {
  if (source?.kind === 'artifact') return allowedOf(source) ? { tier: 'system', variables: 'main', trusted: true, preview: false } : asPreview(server)
  const marked = markedSystem(server.dir)
  if (marked === false) return asPreview(server)
  const uses = appUses(server.code, server.packages && dirname(server.packages.manifest))
  const allowed = source?.kind === 'installation' && (marked === true || allowedOf(source))
  return { tier: serverTier(uses, allowed), variables: uses.includes('env') ? 'main' : 'locale', trusted: true, preview: false }
}

/** Whether an app's packages' install scripts may run for code in `dir` held by `source` (`tierFor`'s `trusted`). */
export function trustedCode(source: AppSource, dir: string): boolean {
  return source.kind === 'artifact' ? allowedOf(source) : markedSystem(dir) !== false
}

/**
 * A server host running `code`'s server.ts (see `tierFor`) for `holder` (none: a check before there is one): its fetch
 * with `scope`'s keys, its notifications to the holder's center, its jobs in sessions, a preview's refusals kept for check_app.
 */
function hostFor(code: AppSource | undefined, holder: AppSource | undefined, data: string, server: NonNullable<AppBuildResult['server']>, scope?: FetchScope, jobs?: AppJobs): ServerHost {
  const packages = server.packages && dirname(server.packages.manifest)
  const { tier, variables, trusted, preview } = tierFor(code, server)
  // Confined as a preview: its requests reach nothing of this computer or its network, as its sockets do (a preview's
  // told for check_app's question).
  const manifest = manifestIn(server.dir)
  const fields = manifest?.fields
  const told = (where: string) => code?.kind === 'artifact' && noteRefusal(code, { power: 'network', detail: where })
  const near = preview && { ...scope, refuseLocal: told }
  return startServerHost({
    entry: serverHostEntry(),
    tier,
    variables,
    preview,
    ...(code?.kind === 'artifact' && { refused: (refusal: Refusal) => noteRefusal(code, refusal) }),
    // The scripts npm did not run when it fetched the packages, once, before code the user trusts needs them.
    ...(packages && trusted && { beforeStart: () => runPackageScripts(packages) }),
    server,
    data,
    jobs,
    lists: () => ({
      projects: listProjects(),
      sessions: serverSessions(!!jobs),
      ...(fields?.length && { settings: { fields, values: holder && settingsOf(holder) } }),
      ...(manifest?.accounts && { accounts: accountsFor(holder, manifest) })
    }),
    refusedPorts: renshiPorts,
    fetch: (req) => appFetch(req, near || scope),
    // Signed in by main with the same keys and rules as its requests (`mail.ts`).
    mail: (req) => openMail(req, near || scope),
    mailServers,
    notify: (method, value) => {
      const to = notificationsOf(holder)
      if (method === 'sync') to.sync(value as Parameters<ServerNotifications['sync']>[0])
      else to.send(value as Parameters<ServerNotifications['send']>[0])
    }
  })
}

/** Whether the holder's running server.ts gets the sessions its calls come from. */
export const hasSessions = (source: AppSource): boolean => loaded.get(appKey(source))?.session === true

export const loadedServer = (key: string): Promise<ServerModule> | undefined => loaded.get(key)?.exports

/** Forgets an app's server module and stops its child: resolves once it is gone, its database free to be replaced. */
export function unloadServer(key: string): Promise<void> {
  const found = loaded.get(key)
  loaded.delete(key)
  return found ? found.host.stop() : Promise.resolve()
}

/**
 * Runs a tool of the app's own server `server` in the holder's own process (loaded first: `loadServer`), its input
 * checked there: what `run` gave for a page, the answer (`forAgent`'s) for an agent.
 */
export async function callTool(holder: AppSource, server: string, name: string, input: unknown, from: AppCall): Promise<ToolOutcome> {
  const host = loaded.get(appKey(holder))?.host
  if (!host) throw new Error("The app's program is not running.")
  return (await host.call([TOOL_CALL, server, name], [input], from)) as ToolOutcome
}

/** The tools of the holder's own servers, as its running program listed them. */
export async function loadedTools(holder: AppSource): Promise<Record<string, ToolListing> | undefined> {
  return loaded.get(appKey(holder))?.host.tools()
}

/** Calls a function of server.ts. `from` (who calls, from which session) reaches it as its last argument, in the holder's own process. */
export async function callServer(exports: ServerModule, name: string, args: unknown[], from?: AppCall & { holder: AppSource }): Promise<unknown> {
  const fn = exports[name]
  if (typeof fn !== 'function') {
    const names = Object.keys(exports).filter((k) => typeof exports[k] === 'function')
    throw new Error(`server.ts exports no function "${name}"${names.length ? ` (it has ${names.join(', ')})` : ''}.`)
  }
  const result = await (from ? loaded.get(appKey(from.holder))?.host.call([name], args, from) : (fn as (...a: unknown[]) => unknown)(...args))
  // What crosses to the app is JSON.
  return result === undefined ? undefined : JSON.parse(JSON.stringify(result))
}

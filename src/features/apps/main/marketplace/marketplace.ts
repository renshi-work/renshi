import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { homeDir } from '../electron'
import {
  type AppFilesResult,
  type AppGithubProblem,
  type AppInstallStatus,
  type AppKeyChecks,
  type AppLinkResult,
  type AppListing,
  type AppManifest,
  type AppPublishDraft,
  type AppPublishResult,
  type AppRefusal,
  type AppRepository,
  type AppRepositoryInfo,
  appSlug,
  type AppShareOwners,
  type AppShareResult,
  type AppShareTarget,
  type AppUpdateFailure,
  type AppUpdateResult,
  INCLUDED_PUBLISHER,
  previewHolderId,
  refusedKeys,
  refusedLines,
  USER_PUBLISHER
} from '../../shared'
import type { AppInstallation, AppSource } from '../../shared'
import { ghInstallHint, isRecord, readJson, writeJsonAtomic } from '../../../../main/platform'
import { gh, git, githubSignIn, githubSlug, githubUser, knownGhProblem } from '../../../../main/platform/git'
import { applySettingsAction, appsHost, getSettings } from '../host'
import { buildApp as compileApp, iconData, manifestFile, readManifest, readStrictManifest } from '../build/compile'
import { refreshConnector } from '../connector/connector'
import { isAllowed, restartApp, startPreviewData, stopAppServer } from '../apps'
import { appDataDir, appFolder, appManifest, holder, installation } from '../keys/holders'
import { checkKeysIn, saveAppKeys, savedKeyValues, withScratchData } from '../keys/keys'
import { appJobsEnded, withFreshServer } from '../server/server'
import { appCommit, appDir, archiveApp, commitApp, commitHandEdits, copyAppFiles, includedAppsDir, newUserAppId, publishable, publishedFiles, sameFiles, stageApp, stageDownload, swapApp, userAppsDir, writeFiles } from '../sharing/folders'
import { isLicenseFile, isUnreviewed } from './facts'
import { gitMissing, hostRefusal, hostWords, problemOf } from '../sharing/problems'
import { changedMigration, nextMigration, prepareMigration, triedMigrations, tryMigrations, type PreparedMigration } from '../data/migrations'
import {
  addressOf,
  fetchRepository,
  filesAt,
  forgetRepository,
  hasVersion,
  headCommit,
  inTurn,
  isNewer,
  isPublic,
  isUnchanged,
  parseAddress,
  pruneRepositories,
  type PublishedApp,
  type RepositoryAddress,
  pushVersion,
  readApps,
  readFiles,
  RepositoryMoved,
  Unlisted,
  reposDir,
  takenNames,
  isOneAppRepository,
  ROOT_APP
} from '../sharing/repositories'
import { appOfFiles, artifactApp, installationsOf, isLastEdited, moveArtifacts, setArtifactApp } from '../sharing/sources'
import { noteAppSkills, readAppSkills } from '../skills'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * The Marketplace: the apps shipped with Renshi, the user's own, and those shared from Git repositories
 * (repositories.ts). Looking for updates only fetches; an installed app changes when the user clicks Update or
 * publishes (`applyVersion`), for all its installations or none.
 */

// ---- what the last checks found -------------------------------------------------------------------

interface RepositoryState {
  canPublish?: boolean
  /** Anyone can read it. */
  public?: boolean
  lost?: boolean
}
interface State {
  repositories: Record<string, RepositoryState>
  /** The last failed try of each app's update. */
  failures: Record<string, AppUpdateFailure>
}

let state: State | undefined
const stateFile = () => join(reposDir(), 'state.json')

function getState(): State {
  if (state) return state
  // A cache: what a broken file held comes back with the next fetch.
  state = { repositories: {}, failures: {}, ...readJson<Partial<State>>(stateFile(), { fallback: {}, guard: isRecord, cache: true }) }
  return state
}

function saveState(change: (state: State) => void) {
  change(getState())
  writeJsonAtomic(stateFile(), state, { space: 2 })
}

/** A push went through: the user publishes to that repository (GitHub's own answer still wins at the next fetch). */
function notePublishes(repository: string) {
  try {
    saveState((s) => (s.repositories[repository] = { ...s.repositories[repository], canPublish: true }))
  } catch (err) {
    // Only what the Marketplace says of the repository's apps: never a reason for a share to fail.
    console.warn(`Noting that you publish to ${repository}:`, err)
  }
}

/** The apps of each repository's copy, read once per fetch. */
const published = new Map<string, Promise<PublishedApp[]>>()
function appsOf(repository: string): Promise<PublishedApp[]> {
  let found = published.get(repository)
  if (!found) {
    found = readApps(repository).catch((err) => {
      console.warn(`Apps of ${repository}:`, err)
      return []
    })
    published.set(repository, found)
  }
  return found
}

const changed = () => appsHost().changed()

const repositoryOf = (id: string) => getSettings().appRepositories.find((r) => r.id === id)

/** A shared app's repository and name in it; undefined for Renshi's, the user's own, and a repository the user removed. */
function sharedFrom(appId: string): { repository: AppRepository; slug: string } | undefined {
  const [publisher, slug] = appId.split('/')
  const repository = repositoryOf(publisher)
  return repository && { repository, slug }
}

const publishedApp = async (appId: string) => {
  const from = sharedFrom(appId)
  return from && (await appsOf(from.repository.id)).find((a) => a.slug === from.slug)
}

const installationsOfApp = (appId: string) => getSettings().apps.filter((a) => a.app === appId)

// ---- the list -------------------------------------------------------------------------------------

const updating = new Set<string>()

const localApps = (): LocalApp[] => [includedAppsDir(), userAppsDir()].flatMap(appsIn)

/** The apps shipped with Renshi. */
export const includedApps = (): LocalApp[] => appsIn(includedAppsDir())

interface LocalApp {
  id: string
  dir: string
  manifest: AppManifest
}

function appsIn(root: string): LocalApp[] {
  if (!existsSync(root)) return []
  const folders = (dir: string) =>
    readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
  return folders(root).flatMap((publisher) =>
    folders(join(root, publisher)).flatMap((name) => {
      const dir = join(root, publisher, name)
      try {
        return manifestFile(dir) ? [{ id: `${publisher}/${name}`, dir, manifest: readManifest(dir) }] : []
      } catch {
        // A broken manifest: not listed.
        return []
      }
    })
  )
}

const aboutOf = (dir: string) => {
  const file = readdirSync(dir, { withFileTypes: true }).find((e) => e.isFile() && e.name.toLowerCase() === 'readme.md')?.name
  return file && readFileSync(join(dir, file), 'utf8').trim()
}

const hasLicenseFile = (dir: string) => readdirSync(dir, { withFileTypes: true }).some((e) => e.isFile() && isLicenseFile(e.name))

export async function listApps(): Promise<AppListing[]> {
  const out: AppListing[] = []
  const installed = new Set(getSettings().apps.map((a) => a.app))
  const local = new Map(localApps().map((a) => [a.id, a]))
  const shared = new Map<string, { repository: AppRepository; found: PublishedApp }>()
  for (const repository of getSettings().appRepositories) {
    for (const found of await appsOf(repository.id)) shared.set(`${repository.id}/${found.slug}`, { repository, found })
  }
  for (const { id, dir, manifest } of local.values()) {
    const [publisher] = id.split('/')
    const own = publisher === USER_PUBLISHER
    const included = publisher === INCLUDED_PUBLISHER
    // What an uninstalled shared app leaves on this computer is not the app people get.
    if (!own && !included && !installed.has(id)) continue
    const from = shared.get(id)
    const latest = from?.found
    const update = latest && isNewer(latest.version, manifest.version ?? '0') ? latest : undefined
    const asked = new Set(manifest.keys?.map((k) => k.name))
    const failed = getState().failures[id]
    const version = latest?.history.find((v) => v.version === manifest.version)
    const icon = iconData(dir, manifest.icon)
    const about = aboutOf(dir)
    const licenseFile = hasLicenseFile(dir)
    out.push({
      id,
      manifest,
      included,
      ...(icon && { icon }),
      ...(about && { about }),
      ...(!own && manifest.author && { author: manifest.author }),
      ...(licenseFile && { licenseFile }),
      owner: own || (!!from && getState().repositories[publisher]?.canPublish !== false),
      ...(isUnreviewed({ own, included, canPublish: getState().repositories[publisher]?.canPublish }) && { unreviewed: true }),
      ...(manifest.version && { version: manifest.version }),
      ...(!included && { versionAt: version?.at ?? statSync(manifestFile(dir)!).mtimeMs }),
      ...(from && { repository: listedRepository(from.repository) }),
      history: latest?.history ?? [],
      ...(update && { update: { version: update.version, keys: (update.manifest.keys ?? []).filter((k) => !asked.has(k.name)) } }),
      ...(updating.has(id) && { updating: true }),
      ...(update && failed?.version === update.version && { updateFailed: failed })
    })
  }
  for (const [id, { repository, found }] of shared) {
    if (installed.has(id) && local.has(id)) continue
    out.push({
      id,
      manifest: found.manifest,
      included: false,
      ...(found.icon && { icon: found.icon }),
      ...(found.about && { about: found.about }),
      ...(found.author && { author: found.author }),
      ...(found.licenseFile && { licenseFile: true }),
      owner: getState().repositories[repository.id]?.canPublish !== false,
      ...(isUnreviewed({ own: false, included: false, canPublish: getState().repositories[repository.id]?.canPublish }) && { unreviewed: true }),
      version: found.version,
      versionAt: found.at,
      repository: listedRepository(repository),
      history: found.history
    })
  }
  return out
}

function listedRepository(repository: AppRepository) {
  const { name, github } = addressOf(repository)
  return { id: repository.id, name, url: github ? `https://github.com/${github}` : repository.url }
}

// ---- repositories ---------------------------------------------------------------------------------

export const listRepositories = (): Promise<AppRepositoryInfo[]> =>
  Promise.all(
    getSettings().appRepositories.map(async (repository) => {
      const known = getState().repositories[repository.id]
      const oneApp = await isOneAppRepository(repository.id).catch(() => false)
      return { ...repository, name: addressOf(repository).name, apps: (await appsOf(repository.id)).length, ...(oneApp && { oneApp }), ...known }
    })
  )

interface GithubRepository {
  push: boolean
  admin: boolean
  visibility: 'private' | 'public' | 'internal'
  organization: boolean
}

/** What GitHub says of a repository to the signed-in account; undefined anywhere else, or when it does not answer. */
async function githubRepository(slug: string | undefined): Promise<GithubRepository | undefined> {
  if (!slug || !(await githubUser())) return undefined
  try {
    return JSON.parse(await gh(['api', `repos/${slug}`, '--jq', '{push: .permissions.push, admin: .permissions.admin, visibility, organization: (.owner.type == "Organization")}'], 15_000)) as GithubRepository
  } catch {
    return undefined
  }
}

/** Fetches a repository and notes whether the user may publish to it; its default branch. */
async function refresh(repository: AppRepository): Promise<string> {
  const branch = await fetchRepository(repository)
  published.delete(repository.id)
  const info = await githubRepository(addressOf(repository).github)
  const before = getState().repositories[repository.id]
  const open = info ? info.visibility === 'public' : await isPublic(repository).catch(() => before?.public ?? false)
  const canPublish = info?.push ?? before?.canPublish
  saveState((s) => (s.repositories[repository.id] = { ...(canPublish !== undefined && { canPublish }), ...(open && { public: true }) }))
  return branch
}

let checking: Promise<void> | undefined
/** Looks for new published versions. Nothing installed changes. */
export function checkUpdates(): Promise<void> {
  checking ??= (async () => {
    await Promise.all(
      getSettings().appRepositories.map((repository) =>
        inTurn(repository.id, () => refresh(repository)).catch(async (err) => {
          const problem = await problemOf(err, addressOf(repository))
          if (problem?.problem === 'access') saveState((s) => (s.repositories[repository.id] = { ...s.repositories[repository.id], lost: true }))
          else if (!problem) console.warn(`Apps of ${repository.url}:`, err)
        })
      )
    )
    changed()
  })().finally(() => (checking = undefined))
  return checking
}

/** At launch, then every four hours. */
export function startUpdateChecks() {
  pruneRepositories(getSettings().appRepositories.map((r) => r.id))
  setTimeout(() => void checkUpdates(), 8_000)
  setInterval(() => void checkUpdates(), 4 * 60 * 60_000)
}

export async function findAppsAt(link: string): Promise<AppLinkResult> {
  const address = parseAddress(link)
  if (!address) return { problem: 'none' }
  try {
    await inTurn(address.id, () => fetchRepository(address))
  } catch (err) {
    const problem = await problemOf(err, address)
    if (problem) return problem
    throw new Error(hostWords(err), { cause: err })
  }
  published.delete(address.id)
  const apps = await appsOf(address.id)
  if (!apps.length) return { problem: 'none' }
  return { name: address.name, apps: apps.map((a) => ({ id: `${address.id}/${a.slug}`, manifest: a.manifest, ...(a.icon && { icon: a.icon }) })) }
}

export async function addRepository(link: string) {
  const address = parseAddress(link)
  if (!address) throw new Error('There is no Renshi app at this link.')
  await inTurn(address.id, () => refresh(address))
  keepRepository(address)
}

function keepRepository({ id, url }: AppRepository) {
  applySettingsAction({ type: 'app.repository.save', repository: { id, url } })
  changed()
}

/** Its installed apps stay as they are, without updates. */
export function removeRepository(id: string) {
  applySettingsAction({ type: 'app.repository.remove', id })
  saveState((s) => delete s.repositories[id])
  published.delete(id)
  void inTurn(id, async () => forgetRepository(id))
  changed()
}

// ---- installing and updating a shared app ---------------------------------------------------------

/** What an app is, for its install dialog: nothing of a shared one is here before Install. */
export async function manifestOf(appId: string): Promise<AppManifest> {
  const latest = installationsOfApp(appId).length ? undefined : await publishedApp(appId)
  return latest?.manifest ?? appManifest(appId)
}

/**
 * Install, before the first installation: the latest version's files, staged apart (`stageDownload`). The token goes to
 * the key check and to `createInstallation`, which makes them the app's; `discardDownload` drops them. Undefined when
 * there is nothing to download (not shared, or another installation runs the version that is here: Update moves them all).
 */
export async function downloadApp(appId: string): Promise<string | undefined> {
  const from = sharedFrom(appId)
  if (!from || (installationsOfApp(appId).length && existsSync(appDir(appId)))) return undefined
  const latest = await publishedApp(appId)
  if (!latest) throw new Error('The app is not in its repository any more.')
  return stageDownload(appId, await readFiles(from.repository.id, from.slug), latest.version, latest.author)
}

class UpdateFailed extends Error {
  constructor(
    message: string,
    readonly installation?: string
  ) {
    super(message)
  }
}

/**
 * The staged files become the app's, for every installation or none: they compile, their migrations work on a copy of
 * each installation's data, then everything changes in one go. Throws with nothing changed.
 */
async function applyStaged(appId: string, staged: string): Promise<string[]> {
  const dataOf = (id: string) => appDataDir({ kind: 'installation', installationId: id })
  const { build } = await compileApp(staged)
  if (build.error) throw new UpdateFailed(build.error)
  const installations = installationsOfApp(appId)
  const prepared: PreparedMigration[] = []
  const sources = installations.map((found) => ({ kind: 'installation' as const, installationId: found.id }))
  // Their jobs end first: a test run is not cut short by an update.
  await appJobsEnded(sources)
  // Their server hosts write from processes of their own: gone first. Then, from here to the end of the block, nothing
  // else runs: no write can fall between a copy and the database it replaces.
  await Promise.all(sources.map(stopAppServer))
  try {
    for (const found of installations) {
      const error = tryMigrations(staged, dataOf(found.id), appDir(appId))
      if (error) throw new UpdateFailed(error, found.name)
      try {
        const next = prepareMigration(staged, dataOf(found.id))
        if (next) prepared.push(next)
      } catch (err) {
        throw new UpdateFailed(errorMessage(err), found.name)
      }
    }
    swapApp(appId, staged)
  } catch (err) {
    for (const next of prepared) next.discard()
    throw err
  }
  // The new files are in place: a database left behind here (a crash, a full disk) is brought up to them when its app opens.
  for (const next of prepared) {
    try {
      next.commit(true)
    } catch (err) {
      console.warn(`Update of ${appId}:`, err)
    }
  }
  await Promise.all(sources.map(restartApp))
  const now = Date.now()
  for (const { id } of installations) {
    const found = installation(id)
    if (found) applySettingsAction({ type: 'app.save', installation: { ...found, updatedAt: now } })
  }
  noteAppSkills()
  return connectNew(installations.map((a) => a.id))
}

/** The servers an update brought (or changed) sign in now; the installations that have tools of one for the first time. */
async function connectNew(ids: string[]): Promise<string[]> {
  const added: string[] = []
  for (const id of ids) {
    const listed = () => Object.entries(holder(id)?.connectors ?? {}).flatMap(([name, state]) => (state.tools ? [name] : []))
    const had = listed()
    await refreshConnector(id)
    if (listed().some((name) => !had.includes(name))) added.push(id)
  }
  return added
}

/** Brings an installed shared app to its latest published version. `keys`: those it did not ask for before. */
export async function updateApp(appId: string, keys: Record<string, string> = {}): Promise<AppUpdateResult> {
  const from = sharedFrom(appId)
  const latest = await publishedApp(appId)
  if (!from || !latest) throw new Error('The app is not in its repository any more.')
  if (updating.has(appId)) throw new Error('The update is under way.')
  updating.add(appId)
  changed()
  let staged: string | undefined
  try {
    staged = stageApp(appId, await readFiles(from.repository.id, from.slug), latest.version, latest.author)
    const entered: { id: string; typed: Record<string, string>; checks: AppKeyChecks }[] = []
    for (const { id, keys: own = [] } of installationsOfApp(appId)) {
      const typed = Object.fromEntries(Object.entries(keys).filter(([name, value]) => !own.includes(name) && value.trim()))
      if (Object.keys(typed).length) entered.push({ id, typed, checks: await checkKeysIn(staged, typed, id) })
    }
    const refused = [...new Set(entered.flatMap(({ checks }) => refusedKeys(checks)))]
    if (refused.length) return { ok: false, refused, lines: Object.assign({}, ...entered.map(({ checks }) => refusedLines(checks))) }
    const connectorAdded = await applyStaged(appId, staged)
    for (const { id, typed, checks } of entered) saveAppKeys(id, appManifest(appId).keys ?? [], typed, checks)
    saveState((s) => delete s.failures[appId])
    return { ok: true, connectorAdded }
  } catch (err) {
    const failed: AppUpdateFailure = {
      version: latest.version,
      ...(err instanceof UpdateFailed && err.installation && { installation: err.installation }),
      details: errorMessage(err)
    }
    saveState((s) => (s.failures[appId] = failed))
    return { ok: false, failed }
  } finally {
    if (staged) rmSync(staged, { recursive: true, force: true })
    updating.delete(appId)
    changed()
  }
}

/** Why nothing was installed or published, in words for the user. */
class Refused extends Error {}

/**
 * The app's own files are not fit to go out: `problem` alone, the button "Fix with the agent" asking for the rest
 * (Share, Publish); `message` ends with what to ask the agent (Install).
 */
class NotReady extends Refused {
  constructor(
    readonly problem: string,
    ask: string
  ) {
    super(`${problem}${problem.includes('\n') ? '\n' : ' '}${ask}`)
  }
}

/** A refusal's line, ending with `ending` after its first line: a list (skills) stays under it. */
function refusal(message: string, ending: string, more: Omit<AppRefusal, 'ok' | 'problem' | 'message'> = {}): AppRefusal {
  const [first, ...rest] = message.trim().split('\n')
  return { ok: false, problem: 'refused', message: [`${first.replace(/[.:]?$/, '.')} ${ending}`, ...rest].join('\n'), ...more }
}

/** Why a share or publish failed, for what is not the repository's access: the result, else undefined. */
function failure(err: unknown, address: RepositoryAddress, verb: 'sharing' | 'publishing'): AppRefusal | undefined {
  const ending = verb === 'sharing' ? 'Nothing was shared.' : 'Nothing was changed.'
  if (err instanceof NotReady) return refusal(err.problem, ending, { fix: err.problem })
  if (err instanceof Refused) return refusal(err.message, ending)
  if (err instanceof RepositoryMoved) return refusal(`${address.name} changed while Renshi was ${verb}`, ending, { action: 'again' })
  if (gitMissing(err)) return refusal(verb === 'sharing' ? 'Sharing needs Git' : 'Publishing needs Git', ending, { action: 'install-git' })
  return undefined
}

// ---- the user's own apps --------------------------------------------------------------------------

/**
 * What would make an app's files unfit to install or publish for its installations; its agent's check_app does the same.
 * `of`: the preview the files come from (its last look runs as the preview does: confined unless the user allowed it).
 */
async function assertReady(dir: string, installations: AppInstallation[], of?: AppSource) {
  try {
    readStrictManifest(dir)
  } catch (err) {
    throw new NotReady(errorMessage(err), 'Ask the agent to fix it.')
  }
  const { problems } = readAppSkills(dir)
  if (problems.length) throw new NotReady(`Its skills need fixing:\n${problems.map((p) => `- ${p}`).join('\n')}`, 'Ask the agent to fix them.')
  const next = await nextMigration(dir).catch((err) => {
    console.warn(`Tables of ${dir}:`, err)
    throw new NotReady('Its schema.ts does not work.', 'Ask the agent to check it again.')
  })
  if (next) throw new NotReady('This app’s tables changed since the agent last checked it.', 'Ask the agent to check it again.')
  const { build, server } = await compileApp(dir)
  if (build.error) throw new NotReady('The app does not compile.', 'Ask the agent to check it again.')
  try {
    // Loaded once in a throwaway child, as its installations will load it.
    if (server) await withScratchData((data) => withFreshServer(data, server, undefined, async () => {}, of))
  } catch (err) {
    // Only a file it lacks: anything else may be the missing data's doing.
    const { code, message } = err as NodeJS.ErrnoException
    if (code === 'ENOENT' || code === 'MODULE_NOT_FOUND') throw new NotReady(`The app needs a file that is not part of it (${message.split('\n')[0]}).`, 'Ask the agent to fix it.')
  }
  for (const found of installations) {
    if (tryMigrations(dir, appDataDir({ kind: 'installation', installationId: found.id }), appDir(found.app))) {
      throw new NotReady(`This update does not work with the data of “${found.name}”.`, 'Ask the agent to check the app again.')
    }
  }
}

/** The same for the files that go out, without what stays here: nobody should get an app that misses some. */
async function assertPublishable(appId: string, files: Map<string, Buffer>, version: string, of?: AppSource) {
  assertNoSecrets(files)
  const staged = stageApp(appId, files, version, undefined)
  try {
    await assertReady(staged, installationsOfApp(appId), of)
  } finally {
    rmSync(staged, { recursive: true, force: true })
  }
}

/** Apps being shared: their folder is about to become their repository's. */
const sharing = new Set<string>()

/** Whether nothing happened to an artifact's app since the artifact started from it or went out as it. */
async function isUpToDate(artifact: { sessionId: string; artifactId: string }): Promise<boolean> {
  const known = artifactApp(artifact)
  if (!known) return true
  if (known.merging) return false
  const from = sharedFrom(known.app)
  if (from) return isUnchanged(from.repository.id, from.slug, known.base ?? '')
  // Installed before its commit was noted, or without a Git history.
  if (known.base === undefined) return isLastEdited(artifact)
  return known.base === (await appCommit(appDir(known.app)))
}

/** The files an artifact started from; undefined when that is not known. */
async function baseFiles({ app: appId, base }: { app: string; base?: string }): Promise<Map<string, Buffer> | undefined> {
  if (!base) return undefined
  const from = sharedFrom(appId)
  return (from ? readFiles(from.repository.id, from.slug, base) : filesAt(join(appDir(appId), '.git'), base)).catch(() => undefined)
}

const hashesOf = (files: Map<string, Buffer>) => Object.fromEntries([...files].map(([path, content]) => [path, createHash('sha256').update(content).digest('hex')]))

/** Where the two sides to merge are, for the agent. */
const compareDir = (sessionId: string, appId: string) => join(appsHost().contextFolder(sessionId), 'published', appId.split('/')[1])

/**
 * check_app after "Include it with the agent". Their changes count as included once every file they changed is theirs,
 * or was changed here since; `merged`: the agent compared the others and ours are right. What is left, for the agent.
 */
export async function finishInclude(artifact: { sessionId: string; artifactId: string }, merged = false): Promise<{ left: string[]; theirs: string } | undefined> {
  const known = artifactApp(artifact)
  if (!known?.merging) return undefined
  const { base, ours: then } = known.merging
  const before = await baseFiles(known)
  const theirs = (await baseFiles({ app: known.app, base })) ?? new Map<string, Buffer>()
  const ours = publishedFiles(appFolder({ kind: 'artifact', ...artifact }))
  const now = hashesOf(ours)
  // As sameFiles compares them: package.json whatever its version.
  const same = (path: string, a: Map<string, Buffer>, b: Map<string, Buffer>) => {
    const only = (files: Map<string, Buffer>) => new Map([...files].filter(([name]) => name === path))
    return sameFiles(only(a), only(b))
  }
  const isPublished = publishable(theirs)
  const left = merged
    ? []
    : [...new Set([...(before?.keys() ?? []), ...theirs.keys()])].filter(
        (path) => isPublished(path) && !/(^|\/)\./.test(path) && !(before && same(path, before, theirs)) && !same(path, ours, theirs) && now[path] === then[path]
      )
  if (!left.length) setArtifactApp(artifact, { app: known.app, base, merging: undefined })
  return { left, theirs: join(compareDir(artifact.sessionId, known.app), 'theirs') }
}

/** Whether the user may change an app (listApps' `owner`, for an installed one). */
function mayChange(appId: string): boolean {
  const [publisher] = appId.split('/')
  if (publisher === USER_PUBLISHER) return true
  return !!sharedFrom(appId) && getState().repositories[publisher!]?.canPublish !== false
}

/**
 * A folder artifact that is no app's but holds an installed app the user may change (`appOfFiles`: the agent wrote it
 * without edit_app) becomes that app's, from its latest commit: Update app / Publish… change it, never make a second one.
 */
async function adoptArtifact(artifact: { sessionId: string; artifactId: string }) {
  if (artifactApp(artifact)) return
  let manifest
  try {
    manifest = readManifest(appFolder({ kind: 'artifact', ...artifact }))
  } catch {
    return
  }
  const owned = [...new Set(getSettings().apps.map((a) => a.app))]
    .filter((id) => mayChange(id) && existsSync(appDir(id)))
    .flatMap((id) => {
      try {
        return [{ id, name: appManifest(id).name }]
      } catch {
        return []
      }
    })
  const app = appOfFiles(manifest, owned)
  if (!app) return
  const from = sharedFrom(app)
  if (!from) await commitHandEdits(appDir(app))
  const base = from ? await headCommit(from.repository.id) : await appCommit(appDir(app))
  setArtifactApp(artifact, { app, base: base ?? '' })
}

/**
 * "Install" / "Update app" on a folder artifact holding an app that is not shared: copies it to
 * `~/renshi/apps/you/<name>/` (a git repository, committed); the same app again from the same artifact. Every
 * installation of it compiles again. Refused when another session changed the app since (`behind`). The installation itself comes from the install dialog (`createInstallation`).
 */
export async function installAppFiles(sessionId: string, artifactId: string): Promise<AppFilesResult> {
  const from = appFolder({ kind: 'artifact', sessionId, artifactId })
  const manifest = readManifest(from)
  await adoptArtifact({ sessionId, artifactId })
  const known = artifactApp({ sessionId, artifactId })?.app
  if (known && !known.startsWith(`${USER_PUBLISHER}/`)) {
    throw new Error(sharedFrom(known) ? 'This app is shared: publish it instead.' : 'This app comes from a repository you removed. Add its link again, or make your own copy.')
  }
  const appId = known ?? newUserAppId(manifest.name)
  if (sharing.has(appId)) throw new Error('This app is being shared.')
  const dir = appDir(appId)
  const update = existsSync(dir)
  if (update) await commitHandEdits(dir)
  if (update && !(await isUpToDate({ sessionId, artifactId }))) return { ok: false, problem: 'behind' }
  const preview = { kind: 'artifact' as const, sessionId, artifactId }
  await assertReady(from, installationsOf({ sessionId, artifactId }), preview)
  // What the user allowed its server.ts (check_app's question) goes with it, and nothing more: without the Allow it runs
  // as its preview did, whatever an earlier version had. What the agent wrote there does not count.
  const allowed = isAllowed(preview)
  copyAppFiles(from, dir, appId, { system: allowed })
  await commitApp(dir, update ? `Update ${manifest.name}` : `Install ${manifest.name}`)
  setArtifactApp({ sessionId, artifactId }, { app: appId, base: await appCommit(dir) })
  const now = Date.now()
  const installed = installationsOfApp(appId)
  for (const { system: _was, ...other } of installed) {
    applySettingsAction({ type: 'app.save', installation: { ...other, updatedAt: now, ...(allowed && { system: true as const }) } })
  }
  noteAppSkills()
  changed()
  return { ok: true, app: appId, connectorAdded: await connectNew(installed.map((a) => a.id)) }
}

/** "Make my own copy": the app's installations move to it, with their views, data and keys. Its package.json says which app it comes from. */
export async function copyApp(appId: string): Promise<string> {
  const { name } = appManifest(appId)
  const own = newUserAppId(name)
  copyAppFiles(appDir(appId), appDir(own), own, { copyOf: appId })
  await commitApp(appDir(own), `Copy of ${name}`)
  const copied = publishedFiles(appDir(own))
  await moveArtifacts(appId, own, await appCommit(appDir(own)), async (artifact) => {
    const before = await baseFiles(artifactApp(artifact)!)
    return !!before && sameFiles(before, copied)
  })
  applySettingsAction({ type: 'app.move', from: appId, to: own })
  await Promise.all(installationsOfApp(own).map((found) => restartApp({ kind: 'installation', installationId: found.id })))
  changed()
  return own
}

/** Whether the user may change an app, or only a copy of it. */
async function assertOwner(appId: string) {
  const found = (await listApps()).find((a) => a.id === appId)
  if (!found?.owner) throw new Error(`Only those who can publish ${found?.manifest.name ?? 'this app'} can change it. Make your own copy first.`)
}

export async function editAppInSession(installationId: string, sessionId: string): Promise<{ artifactId: string }> {
  const found = installation(installationId)
  const host = appsHost()
  if (!found) throw new Error('This app is not installed any more.')
  await assertOwner(found.app)
  const from = sharedFrom(found.app)
  // Offline: the latest version this computer knows.
  if (from) await inTurn(from.repository.id, () => refresh(from.repository)).catch(() => {})
  let folder = appDir(found.app)
  if (!from) await commitHandEdits(folder)
  let base = from ? await headCommit(from.repository.id) : await appCommit(folder)
  // The branch: the latest version, with what was pushed by hand since.
  const latest = from && base ? await readFiles(from.repository.id, from.slug, base).catch(() => undefined) : undefined
  if (latest) {
    folder = join(reposDir(), `edit-${found.app.replace('/', '~')}`)
    rmSync(folder, { recursive: true, force: true })
    writeFiles(latest, folder)
  } else if (from) base = ''
  const { name } = readManifest(folder)
  const artifact = { sessionId, artifactId: host.importArtifact(sessionId, folder, appSlug(name), name) }
  if (folder !== appDir(found.app)) rmSync(folder, { recursive: true, force: true })
  setArtifactApp(artifact, { app: found.app, base })
  applySettingsAction({ type: 'app.preview.save', id: previewHolderId(sessionId, artifact.artifactId), preview: { ...artifact, installation: installationId } })
  await startPreviewData(artifact, installationId)
  changed()
  return { artifactId: artifact.artifactId }
}

export async function appInstallStatus(sessionId: string, artifactId: string): Promise<AppInstallStatus> {
  const source = { sessionId, artifactId }
  await adoptArtifact(source)
  const known = artifactApp(source)
  if (!known) return { installations: 0, outdated: false }
  const installations = installationsOfApp(known.app)
  const from = sharedFrom(known.app)
  const dir = appFolder({ kind: 'artifact', ...source })
  const before = from
    ? await readFiles(from.repository.id, from.slug, known.base || undefined).catch(() => undefined)
    : existsSync(appDir(known.app))
      ? publishedFiles(appDir(known.app))
      : undefined
  const outdated = !before || !sameFiles(publishedFiles(dir), before)
  const status = { app: known.app, installations: installations.length, outdated, ...(from && { repository: from.repository.id }) }
  // Changed elsewhere since: the button says so first, and those changes come in before anything is tried.
  if (!outdated || !installations.length || !(await isUpToDate(source))) return status
  return { ...status, data: await dataState(dir, source) }
}

async function dataState(dir: string, source: { sessionId: string; artifactId: string }): Promise<NonNullable<AppInstallStatus['data']>> {
  try {
    if (await nextMigration(dir)) return { state: 'unchecked' }
  } catch {
    return { state: 'unchecked' }
  }
  // Asked on each change to the artifact: a trial is kept while the files and the database stay the same.
  let fails: AppInstallation | undefined
  for (const found of installationsOf(source)) {
    if (await triedMigrations(dir, appDataDir({ kind: 'installation', installationId: found.id }), appDir(found.app))) {
      fails = found
      break
    }
  }
  return fails ? { state: 'fails', installation: fails.name } : { state: 'works' }
}

// ---- sharing and publishing -----------------------------------------------------------------------

/** Who publishes: the name Git has on this computer, else the GitHub account. */
const publisherName = async () => (await git(homeDir(), ['config', '--global', 'user.name']).catch(() => '')) || (await githubUser()) || 'Renshi'

const minorAfter = (version: string) => {
  const [major = 1, minor = 0] = version.split('.').map(Number)
  return `${major}.${minor + 1}.0`
}

/** No key or secret variable leaves this computer in an app's files. */
function assertNoSecrets(files: Map<string, Buffer>) {
  const variables = appsHost()
    .secretVariables()
    .filter((v) => v.value.length >= 8)
  const keys = savedKeyValues().filter((v) => v.length >= 8)
  for (const [path, content] of files) {
    if (keys.some((key) => content.includes(key))) throw new NotReady(`${path} contains the key of one of your apps.`, 'Ask the agent to take it out.')
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\\nr]+[\w+/=]{16}/.test(String(content))) throw new NotReady(`${path} contains a private key.`, 'Ask the agent to take it out.')
    const variable = variables.find((v) => content.includes(v.value))
    if (variable) throw new NotReady(`${path} contains the value of ${variable.key}.`, 'Ask the agent to take it out, or mark the variable as not secret.')
  }
}

export async function shareOwners(project?: string): Promise<AppShareOwners | AppGithubProblem> {
  const signedIn = await githubSignIn(true)
  if ('problem' in signedIn) return signedIn.problem === 'missing' && ghInstallHint().startsWith('see') ? { problem: 'missing', page: 'https://cli.github.com' } : { problem: signedIn.problem }
  const { login } = signedIn
  let owners = [login]
  try {
    const query = '{ viewer { organizations(first: 100) { nodes { login viewerCanCreateRepositories } } } }'
    const { organizations } = JSON.parse(await gh(['api', 'graphql', '-f', `query=${query}`, '--jq', '.data.viewer'], 15_000)) as {
      organizations: { nodes: { login: string; viewerCanCreateRepositories: boolean }[] }
    }
    owners = [login, ...organizations.nodes.filter((o) => o.viewerCanCreateRepositories).map((o) => o.login)]
  } catch (err) {
    // GitHub will not list the organizations (a sign-in without read:org): the account alone.
    console.warn('GitHub organizations:', err)
  }
  const here = project && (await githubSlug(project))?.split('/')[0].toLowerCase()
  return { login, owners, owner: owners.find((o) => o.toLowerCase() === here) ?? login }
}

/** Shares one of the user's own apps under `name` (the name the user sees it under; default: its manifest's). */
export async function shareApp(appId: string, target: AppShareTarget, name?: string): Promise<AppShareResult> {
  const nothing = (message: string) => refusal(message, 'Nothing was shared.')
  if (!appId.startsWith(`${USER_PUBLISHER}/`)) throw new Error('Only your own apps can be shared.')
  const address = parseAddress(target.kind === 'new' ? `${target.owner}/${target.name}` : target.address)
  if (!address) return nothing('That is not a Git address')
  if (sharing.has(appId)) return nothing('This app is being shared')
  sharing.add(appId)
  try {
    return await shareTo(appId, target, address, nothing, name?.trim() || undefined)
  } finally {
    sharing.delete(appId)
  }
}

async function shareTo(
  appId: string,
  target: AppShareTarget,
  address: NonNullable<ReturnType<typeof parseAddress>>,
  nothing: (message: string) => AppRefusal,
  named?: string
): Promise<AppShareResult> {
  const dir = appDir(appId)
  const manifest = readManifest(dir)
  const name = named ?? manifest.name
  const user = await publisherName()
  const version = /^\d+\.\d+\.\d+$/.test(manifest.version ?? '') ? manifest.version! : '1.0.0'
  /** Shared already, when a later step fails. */
  let pushed: { app: string; url: string } | undefined
  try {
    const files = publishedFiles(dir, { version, author: user, name })
    await assertPublishable(appId, files, version)
    if (target.kind === 'new') {
      try {
        await gh(['repo', 'create', `${target.owner}/${target.name}`, `--${target.visibility}`], 60_000)
      } catch (err) {
        const message = errorMessage(err)
        if (/name already exists/i.test(message)) return { ok: false, problem: 'exists', name: address.name }
        // A sign-in that expired since the dialog opened reads as one.
        const why = knownGhProblem(message)
        if (why === 'offline') return { ok: false, problem: 'offline' }
        if (why) return { ok: false, problem: 'access', name: address.name, github: true, cause: why, details: message }
        return { ...nothing(`GitHub did not create ${address.name}`), details: githubWords(err) }
      }
    }
    const done = await inTurn(address.id, async () => {
      for (let attempt = 1; ; attempt++) {
        const branch = await refresh(address)
        if (target.kind === 'existing' && !target.public && getState().repositories[address.id]?.public) return null
        const taken = await takenNames(address.id)
        if (!taken) throw new Refused(`${address.name} holds one app and has no room for another`)
        // A repository made for it is the app itself; elsewhere it takes a folder (`appSlug` never yields `ROOT_APP` there).
        const base = appSlug(name) === ROOT_APP ? 'my-app' : appSlug(name)
        let slug = target.kind === 'new' && !taken.size ? ROOT_APP : base
        for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
        try {
          return { slug, commit: await pushVersion(address, branch, { slug, version, files, news: 'First version', title: `Share ${name}`, user }) }
        } catch (err) {
          if (!(err instanceof RepositoryMoved) || attempt === 3) throw err
        }
      }
    })
    if (!done) return { ok: false, problem: 'public', name: address.name }
    const { slug, commit } = done
    const shared = `${address.id}/${slug}`
    pushed = { app: shared, url: listedRepository(address).url }
    notePublishes(address.id)
    published.delete(address.id)
    keepRepository(address)
    const staged = stageApp(shared, files, version, user)
    swapApp(shared, staged)
    await moveArtifacts(appId, shared, commit, isUpToDate)
    applySettingsAction({ type: 'app.move', from: appId, to: shared })
    await Promise.all(installationsOfApp(shared).map((found) => restartApp({ kind: 'installation', installationId: found.id })))
    try {
      archiveApp(appId)
    } catch (err) {
      console.warn(`Archiving ${appId}:`, err)
    }
    changed()
    const info = await githubRepository(address.github)
    return {
      ok: true,
      ...pushed,
      ...(info && { visibility: info.visibility }),
      ...(info?.organization && address.github && { organization: address.github.split('/')[0] }),
      ...(info?.admin && { manage: `https://github.com/${address.github}/settings/access` })
    }
  } catch (err) {
    if (pushed) return { ok: true, ...pushed, notice: `${name} was shared, but this computer still runs your own one.`, details: errorMessage(err) }
    const failed = failure(err, address, 'sharing')
    if (failed) return failed
    if (err instanceof Unlisted) {
      return { ok: false, problem: 'refused', message: `${address.name} has the app’s files, but refused its version: nobody can install it.`, details: err.message, action: 'again' }
    }
    const problem = await problemOf(err, address)
    if (problem) return { ok: false, ...problem }
    const { message, ...refused } = hostRefusal(err, address)
    return { ...nothing(message), ...refused }
  }
}

/** GitHub's own reason, without gh's prefix ("GraphQL: … (createRepository)"). */
const githubWords = (err: unknown) =>
  errorMessage(err)
    .split('\n')[0]
    .replace(/^(GraphQL|HTTP \d+): /, '')
    .replace(/ \(\w+\)$/, '')

const artifactOf = (sessionId: string, artifactId: string) => {
  const known = artifactApp({ sessionId, artifactId })
  const from = known && sharedFrom(known.app)
  if (!from) throw new Error('This app is not shared.')
  return { known, ...from }
}

/** The number of the next version: past any tag somebody made by hand. */
async function nextVersion(appId: string, latest: string): Promise<string> {
  const [repository, slug] = appId.split('/')
  let next = minorAfter(latest)
  while (await hasVersion(repository, slug, next)) next = minorAfter(next)
  return next
}

export const isShared = (artifact: { sessionId: string; artifactId: string }) => !!sharedFrom(artifactApp(artifact)?.app ?? '')

/** The agent's "What's new", for the Publish dialog. */
export function noteNews(artifact: { sessionId: string; artifactId: string }, news: string) {
  const known = artifactApp(artifact)
  if (known) setArtifactApp(artifact, { app: known.app, news })
}

export async function publishDraft(sessionId: string, artifactId: string): Promise<AppPublishDraft> {
  const { known } = artifactOf(sessionId, artifactId)
  const latest = await publishedApp(known.app)
  return { version: latest ? await nextVersion(known.app, latest.version) : '1.1.0', news: known.news ?? '' }
}

export async function publishApp(sessionId: string, artifactId: string, news: string): Promise<AppPublishResult> {
  const source = { sessionId, artifactId }
  const { known, repository, slug } = artifactOf(sessionId, artifactId)
  const address = addressOf(repository)
  const refused = (message: string) => refusal(message, 'Nothing was changed.')
  try {
    const dir = appFolder({ kind: 'artifact', ...source })
    const { name } = readManifest(dir)
    const user = await publisherName()
    const result = await inTurn(repository.id, async () => {
      for (let attempt = 1; ; attempt++) {
        const branch = await refresh(repository)
        const latest = await publishedApp(known.app)
        if (!latest) throw new Refused('The app is not in its repository any more')
        if (!(await isUpToDate(source))) return latest.changed
        const next = await nextVersion(known.app, latest.version)
        const files = publishedFiles(dir, { version: next, author: latest.author, system: isAllowed({ kind: 'artifact', ...source }) })
        await assertPublishable(known.app, files, next, { kind: 'artifact', ...source })
        const broken = changedMigration(await readFiles(repository.id, slug), files)
        if (broken) throw new NotReady(`${broken} already ran on people’s data and was changed.`, 'Ask the agent to put it back.')
        try {
          const commit = await pushVersion(repository, branch, { slug, version: next, files, news, title: `${name} ${next}`, user })
          return { commit, version: next }
        } catch (err) {
          if (!(err instanceof RepositoryMoved) || attempt === 3) throw err
        }
      }
    })
    if (!('commit' in result)) return { ok: false, problem: 'behind', ...result }
    const { commit, version } = result
    notePublishes(repository.id)
    published.delete(repository.id)
    setArtifactApp(source, { app: known.app, base: commit, news: undefined })
    // Tried on this computer's data above. Should it fail now, the app's page says so, as for anyone's update.
    if (installationsOfApp(known.app).length) await updateApp(known.app).catch((err) => console.warn(`Update of ${known.app}:`, err))
    changed()
    return { ok: true, version }
  } catch (err) {
    const failed = failure(err, address, 'publishing')
    if (failed) return failed
    if (err instanceof Unlisted) {
      setArtifactApp(source, { app: known.app, base: err.commit })
      return { ok: false, problem: 'refused', message: `${address.name} has the changes, but refused the new version: nobody is offered it yet.`, details: err.message, action: 'again' }
    }
    const problem = await problemOf(err, address)
    if (problem) return { ok: false, ...problem }
    const { message, ...more } = hostRefusal(err, address, 'publish')
    return { ...refused(message), ...more }
  }
}

/** "Include it with the agent": what changed elsewhere, next to the artifact, and the message that asks for the merge. */
export async function includePublished(sessionId: string, artifactId: string): Promise<string> {
  const source = { sessionId, artifactId }
  const known = artifactApp(source)
  if (!known) throw new Error('This app is not installed any more.')
  const from = sharedFrom(known.app)
  const base = from ? await headCommit(from.repository.id) : await appCommit(appDir(known.app))
  const theirs = from ? await readFiles(from.repository.id, from.slug, base) : publishedFiles(appDir(known.app))
  const before = await baseFiles(known)
  const dir = appFolder({ kind: 'artifact', ...source })
  const compare = compareDir(sessionId, known.app)
  rmSync(compare, { recursive: true, force: true })
  writeFiles(theirs, join(compare, 'theirs'))
  if (before) writeFiles(before, join(compare, 'before'))
  // Their migrations ran on people's data; the ones written in this session ran on its preview only.
  if (existsSync(join(dir, 'drizzle'))) cpSync(join(dir, 'drizzle'), join(compare, 'our-migrations'), { recursive: true })
  rmSync(join(dir, 'drizzle'), { recursive: true, force: true })
  writeFiles(new Map([...theirs].filter(([path]) => path.startsWith('drizzle/'))), dir)
  const installed = getSettings().appPreviews?.[previewHolderId(sessionId, artifactId)]?.installation ?? installationsOfApp(known.app)[0]?.id
  await startPreviewData(source, installed && installation(installed) ? installed : undefined)
  setArtifactApp(source, { app: known.app, merging: base ? { base, ours: hashesOf(publishedFiles(dir)) } : undefined })
  const latest = from && (await publishedApp(known.app))?.changed
  return [
    `${latest ? `${latest.by} ${latest.version ? `published version ${latest.version} of` : 'changed'} this app` : 'This app was changed in another session'} while we were changing it. Include those changes in ours, in ${dir}:`,
    ...(before ? [`- ${join(compare, 'before')}: the version we started from`] : []),
    `- ${join(compare, 'theirs')}: the app as it is now, with their changes`,
    before
      ? 'Merge both sets of changes file by file and keep what each side did.'
      : 'The version we started from is not known: whatever only one side has was probably added there, so keep it unless this session removed it. Ask me when it is not clear.',
    `The drizzle/ folder is already theirs: leave it as it is, and let check_app write the migration for our own changes to schema.ts (the ones we had are in ${join(compare, 'our-migrations')}, for reference). Then check the app.`
  ].join('\n')
}

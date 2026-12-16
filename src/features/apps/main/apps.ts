import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  type AppBuild,
  type AppInstallation,
  type AppInstallOptions,
  type AppItemData,
  type AppItemOrigin,
  type AppReport,
  type AppSource,
  type AppSqlRequest,
  type AppSqlResult,
  type PreviewLook,
  appKey,
  previewHolderId,
  previewInstallation,
  USER_PUBLISHER
} from '../shared'
import { appFingerprint, buildApp as compileApp, buildServer, readManifest } from './build/compile'
import { appPackages, runPackageScripts, scriptsToRun } from './build/packages'
import { refreshConnector, resetConnector } from './connector/connector'
import { DB_FILE, appDb, closeAppDb, dataChanged, runSql } from './data/data'
import { copyDatabase, isPending, keepBackup, migrateApp, migrationNames, nextMigration, releasedNames, tryMigrations, type Renames } from './data/migrations'
import { applySettingsAction, appsHost, getSettings } from './host'
import { appDataDir, appFolder, appManifest, fetchScope, holder, installation, keyStore } from './keys/holders'
import { keepKeys, keysOver, withChecks } from './keys/keys'
import { namedNeeds, needLines } from './server/needs'
import { appUses } from './server/powers'
import { callServer, forgetRefusals, loadedServer, loadServer, previewRefusals, trustedCode, unloadServer, type ServerSession } from './server/server'
import { appDir, downloadDir, keepVersion, promoteDownload } from './sharing/folders'
import { readFiles } from './sharing/repositories'
import { artifactApp, artifactOfApp, installationsOf } from './sharing/sources'
import { errorMessage } from '../../../shared/core/errors'

/** An app at work: the version it runs, its build, its server.ts and database, installing and removing it, and what its pages report. */

export { buildApp as compileAppFolder } from './build/compile'

// ---- the version an app runs ----------------------------------------------------------------------

/** What each installation runs, for as long as its app's files stay the same (a launch reads `.version` in its `app/`). */
const running = new Map<string, { version: string; dir: string; updateError?: string }>()

/**
 * The folder an app runs from, its database brought up to it first (migrations.ts). Each installation keeps
 * a copy of the last version that opened (`app/` of its data folder): when a new version's migrations fail on its
 * data, it stays on that one, its data untouched, and `updateError` says why. A preview has no other version: it throws.
 */
async function runnableApp(source: AppSource): Promise<{ dir: string; updateError?: string }> {
  const dir = appFolder(source)
  const data = appDataDir(source)
  const key = appKey(source)
  // Its server host writes the database a migration replaces: it is gone first, so no write falls between the copy
  // and the file that replaces it (and Windows lets the file go).
  const migrate = async (backup: boolean) => {
    if (!isPending(dir, data)) return
    await unloadServer(key)
    migrateApp(dir, data, backup)
  }
  if (source.kind === 'artifact') {
    await migrate(false)
    return { dir }
  }
  const version = `${dir}@${appFingerprint(dir)}`
  const known = running.get(key)
  if (known?.version === version) return known
  const kept = join(data, 'app')
  let next: { version: string; dir: string; updateError?: string } = { version, dir }
  try {
    await migrate(true)
    keepVersion(dir, kept, version)
  } catch (err) {
    if (!existsSync(kept)) throw err
    next = { version, dir: kept, updateError: errorMessage(err) }
  }
  running.set(key, next)
  return next
}

export async function buildApp(source: AppSource): Promise<AppBuild> {
  let app: Awaited<ReturnType<typeof runnableApp>>
  try {
    app = await runnableApp(source)
  } catch (err) {
    const { build } = await compileApp(appFolder(source))
    return { ...build, bundle: undefined, error: build.error ?? `Its data could not be updated: ${errorMessage(err)}` }
  }
  // Code the user trusts gets its packages' install scripts before its pages bundle them, as npm ran them at install.
  if (trustedCode(source, app.dir)) {
    const packages = await appPackages(app.dir).catch(() => undefined)
    if (packages) await runPackageScripts(dirname(packages.manifest)).catch((err: unknown) => console.warn(`Install scripts of ${appKey(source)}:`, err))
  }
  const compiled = await compileApp(app.dir)
  const build: AppBuild = { ...compiled.build, ...(app.updateError && { updateError: app.updateError }) }
  const { server } = compiled
  const key = appKey(source)
  if (!server) {
    void unloadServer(key)
    return build
  }
  try {
    await loadServer(source, appDataDir(source), server, fetchScope(source))
    return build
  } catch (err) {
    return { ...build, bundle: undefined, error: `server.ts: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}` }
  }
}

/** Tells the app's pages when what just ran changed its database. */
function noteData(source: AppSource, always = false) {
  if (dataChanged(appDataDir(source)) || always) appsHost().dataChanged(appKey(source))
}

/** The app's server.ts, built first if it was not yet (or `again`: its files may have changed); undefined when it has none. */
export async function appServer(source: AppSource, again = false) {
  const found = loadedServer(appKey(source))
  if (found && !again) return found
  const { build, server } = await compileApp((await runnableApp(source)).dir)
  if (build.error) throw new Error(build.error)
  return server && loadServer(source, appDataDir(source), server, fetchScope(source))
}

/** A function of the app's server.ts. */
export async function callAppServer(source: AppSource, name: string, args: unknown[]): Promise<unknown> {
  const exports = await appServer(source)
  if (!exports) throw new Error('This app has no server.ts.')
  try {
    return await callServer(exports, name, args)
  } finally {
    noteData(source)
  }
}

/**
 * A session is on one of an app's items: it was started on it (from the app, a notification…) or a message carrying it
 * went out. The app hears of it once here, wherever it happened: `onSession(item, session)` of its server.ts, if it has one.
 */
export async function tellAppOfSession(source: AppSource, item: AppItemData, session: ServerSession) {
  try {
    if (typeof (await appServer(source))?.onSession === 'function') await callAppServer(source, 'onSession', [item, session])
  } catch (err) {
    console.warn(`onSession of ${appKey(source)}:`, err)
  }
}

export function appSql(source: AppSource, req: AppSqlRequest): AppSqlResult {
  try {
    return runSql(appDb(appDataDir(source)), req)
  } finally {
    // A table created changes no row, yet a query may have waited for it.
    noteData(source, req.op === 'exec')
  }
}

/** The migrations of the installed version and, for a shared app, of the published one: others may already run it. */
async function releasedMigrations(appId: string): Promise<string[]> {
  const [publisher, slug] = appId.split('/')
  const published = getSettings().appRepositories.some((r) => r.id === publisher) ? await readFiles(publisher, slug).catch(() => new Map<string, Buffer>()) : new Map<string, Buffer>()
  return [...migrationNames(appDir(appId)), ...[...published.keys()].flatMap((path) => /^drizzle\/([^/]+)\//.exec(path)?.[1] ?? [])]
}

/**
 * check_app on an app's tables: writes the migration schema.ts needs (`renamed` answers its question about renames,
 * `mayDelete` asks the user before people lose what they saved),
 * then tries all of them on a copy of the data of each installation. Lines for the agent; throws when the user's data
 * would not survive the update.
 */
export async function checkAppDatabase(
  source: Extract<AppSource, { kind: 'artifact' }>,
  renamed: Renames | undefined,
  mayDelete: (names: string[]) => Promise<boolean>
): Promise<string[]> {
  const dir = appFolder(source)
  const lines: string[] = []
  const next = await nextMigration(dir, renamed)
  const installed = artifactApp(source)?.app
  // Deleting is the one thing a successful trial cannot protect from: a person decides.
  const deleted = next && installed ? releasedNames(next.deletes, dir, await releasedMigrations(installed)) : []
  if (deleted.length && !(await mayDelete(deleted))) {
    throw new Error(`The user keeps the data of ${deleted.join(', ')}. Put it back in schema.ts as it was and only stop showing it.`)
  }
  if (next) lines.push(`Wrote ${next.write()} from schema.ts:\n${next.sql}`)
  const tried = installationsOf(source)
  const ran = installed && appDir(installed)
  const advice = 'Correct the migration.sql that fails (its tables must end as its snapshot.json says), or, when no version with it was installed or published, delete its folder and change schema.ts. Then check again.'
  for (const found of tried) {
    const error = tryMigrations(dir, appDataDir({ kind: 'installation', installationId: found.id }), ran)
    if (error) throw new Error(`The migrations fail on a copy of the data of "${found.name}", which is installed: ${error}\n${advice}`)
  }
  let error = tryMigrations(dir, appDataDir(source), ran)
  if (error && tried.length) {
    // The preview went through a migration that was corrected since. Its data is a copy: it starts again from the installed one.
    await startPreviewData(source, tried[0].id)
    error = tryMigrations(dir, appDataDir(source), ran)
    if (!error) lines.push(`The preview's data did not fit the migrations any more: it starts again from a copy of "${tried[0].name}".`)
  }
  if (error) throw new Error(`The migrations fail on the preview's data: ${error}\n${advice}`)
  if (next && tried.length) lines.push(`The migrations work on a copy of the installed data (${tried.map((a) => a.name).join(', ')}).`)
  return lines
}

/** A preview starts on a copy of an installation's data (empty without one); what it does there never reaches the installation. */
export async function startPreviewData(artifact: { sessionId: string; artifactId: string }, installationId?: string) {
  const source = { kind: 'artifact' as const, sessionId: artifact.sessionId, artifactId: artifact.artifactId }
  const to = appDataDir(source)
  await restartApp(source)
  mkdirSync(to, { recursive: true })
  if (!installationId && existsSync(join(to, DB_FILE))) keepBackup(to, join(to, DB_FILE))
  for (const suffix of ['', '-wal', '-shm']) rmSync(join(to, `${DB_FILE}${suffix}`), { force: true })
  if (!installationId) return
  const from = appDataDir({ kind: 'installation', installationId })
  copyDatabase(from, join(to, DB_FILE))
  rmSync(join(to, 'files'), { recursive: true, force: true })
  if (existsSync(join(from, 'files'))) cpSync(join(from, 'files'), join(to, 'files'), { recursive: true })
}

// ---- installing -------------------------------------------------------------------------------

/** The preview's data becomes the new installation's: what the user set while building it stays. */
function copyData(from: string, to: string) {
  if (!existsSync(from) || existsSync(join(to, DB_FILE))) return
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from)) cpSync(join(from, entry), join(to, entry), { recursive: true })
}

/**
 * Where an app's item comes from: the installation (a preview borrows the one made from it, as `fetchScope`
 * does) and its app's id and name.
 */
export function appItemOrigin(source: AppSource): AppItemOrigin {
  const found = source.kind === 'installation' ? installation(source.installationId) : previewInstallation(getSettings(), source)
  if (source.kind === 'installation' && !found) throw new Error('This app is not installed any more.')
  const manifest = readManifest(found ? appDir(found.app) : appFolder(source))
  return { app: { ...(found && { id: found.app }), name: manifest.name }, ...(found && { installation: { id: found.id, name: found.name } }) }
}

/**
 * One installation of an app (the install dialog): its name and its keys (keychain), checked by the
 * dialog first. No view yet: the app opens full screen at its home, with Add as view. A shared app's download
 * (`options.staged`) becomes the app's folder here, and only here.
 */
export async function createInstallation(appId: string, options: AppInstallOptions): Promise<AppInstallation> {
  const manifest = options.staged ? readManifest(downloadDir(appId, options.staged)) : appManifest(appId)
  const id = randomUUID()
  const builtIn = options.builtIn ?? (appId.startsWith(`${USER_PUBLISHER}/`) ? artifactOfApp(appId) : undefined)
  const first = !getSettings().apps.some((a) => a.app === appId)
  // The first installation made from an artifact takes what its preview held: the keys entered while building
  // (unless the dialog typed another), their checks and the connector's tools and access.
  const previewId = builtIn && first ? previewHolderId(builtIn.sessionId, builtIn.artifactId) : undefined
  const preview = previewId ? getSettings().appPreviews?.[previewId] : undefined
  // What the user allowed its preview's server.ts goes with it (installAppFiles wrote it into the files too).
  const defs = manifest.keys ?? []
  // Before anything is kept for it: a download that cannot become the app leaves no keys behind.
  if (options.staged) promoteDownload(appId, options.staged)
  // Where they go: as the preview froze a key it brings, else as this version's manifest says (the dialog showed it).
  const own = keepKeys(id, defs, keysOver(defs, previewId ? holder(previewId) : undefined, options.keys), undefined, (name) =>
    (!options.keys[name]?.trim() && preview?.keyHosts?.[name]) || (defs.find((def) => def.name === name)?.hosts ?? [])
  )
  const keyChecks = withChecks(preview?.keyChecks, options.checks ?? {})
  const added: AppInstallation = {
    id,
    app: appId,
    name: options.name.trim() || manifest.name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...(builtIn && { builtIn }),
    ...(own.keys?.length && own),
    ...(Object.keys(keyChecks).length && { keyChecks }),
    ...(preview?.connector && { connector: { ...preview.connector, seenAt: Date.now() } }),
    ...(preview?.allowed && { system: true as const }),
    views: []
  }
  // The first installation made from an artifact starts with what its preview saved.
  if (builtIn && first) {
    copyData(appDataDir({ kind: 'artifact', ...builtIn }), appDataDir({ kind: 'installation', installationId: id }))
  }
  applySettingsAction({ type: 'app.save', installation: added })
  // The preview now runs as the installation: its own key and connector go (the keychain keeps one copy).
  if (previewId) forgetPreview(previewId, true)
  // Its connector's tools, listed once (the install toast says what the agent may do with them); a connector
  // that does not answer leaves the installation as it is: its tab says so.
  await refreshConnector(id)
  return installation(id) ?? added
}

/** An app's server host stopped (the next call starts it again): resolves once it is gone, its database free. */
export const stopAppServer = (source: AppSource): Promise<void> => unloadServer(appKey(source))

/** An app has new files or data: it starts again on them. Resolves once its server host is gone. */
export function restartApp(source: AppSource): Promise<void> {
  const stopped = unloadServer(appKey(source))
  closeAppDb(appDataDir(source))
  running.delete(appKey(source))
  return stopped
}

/**
 * A preview's own keys and connector, gone: moved by its first Install (`installed`: its Alerts tab's switches and what
 * the user allowed or declined its server.ts stay the preview's), or its artifact was deleted (everything goes).
 */
export function forgetPreview(previewId: string, installed = false) {
  resetConnector(previewId)
  keyStore.prune((id) => !id.startsWith(`${previewId}:`))
  const preview = getSettings().appPreviews?.[previewId]
  if (!preview) return
  const kept = installed &&
    (preview.alerts || preview.allowed || preview.declined) && {
      sessionId: preview.sessionId,
      artifactId: preview.artifactId,
      ...(preview.alerts && { alerts: preview.alerts }),
      ...(preview.allowed && { allowed: preview.allowed }),
      ...(preview.declined && { declined: preview.declined })
    }
  applySettingsAction({ type: 'app.preview.save', id: previewId, preview: kept || null })
}

/** Uninstall: the installation, its views, its database and files, its keys. The app's own folder stays. */
export async function uninstallApp(installationId: string) {
  const source: AppSource = { kind: 'installation', installationId }
  const stopped = unloadServer(appKey(source))
  resetConnector(installationId)
  // Its server host lets go of the files first (Windows keeps an open one).
  await stopped
  const data = appDataDir(source)
  closeAppDb(data)
  running.delete(appKey(source))
  rmSync(data, { recursive: true, force: true })
  keyStore.prune((id) => !id.startsWith(`${installationId}:`))
  applySettingsAction({ type: 'app.remove', id: installationId })
}

// ---- what a preview's server.ts may do (check_app's one question) -----------------------------

/** Whether the user let a preview's server.ts have all of Node. */
export const isAllowed = (source: AppSource): boolean => source.kind === 'artifact' && getSettings().appPreviews?.[appKey(source)]?.allowed === true

/**
 * What a preview's server.ts needs beyond its confinement, in words for the user and the agent: what its confinement
 * refused since it was last asked, what its code and packages name beyond files (commands, native code…: Install keeps
 * it confined without the Allow), and its packages' install scripts that did not run. None once allowed, or with no
 * server.ts (pages need no script: they are bundled).
 */
export async function previewNeeds(source: AppSource): Promise<string[]> {
  if (source.kind !== 'artifact' || isAllowed(source)) return []
  const server = await buildServer(appFolder(source)).catch(() => undefined)
  const packages = server?.packages && dirname(server.packages.manifest)
  const scripts = packages ? scriptsToRun(packages) : []
  const named = server ? namedNeeds(appUses(server.code, packages)) : []
  return needLines([...previewRefusals(source), ...named], scripts, homedir())
}

/** The kinds of need the user declined a preview ("run commands"): kept with it, so asked again only for another. */
export const declinedNeeds = (source: Extract<AppSource, { kind: 'artifact' }>): string[] => getSettings().appPreviews?.[appKey(source)]?.declined ?? []

export function declineNeeds(source: Extract<AppSource, { kind: 'artifact' }>, kinds: string[]) {
  const id = appKey(source)
  const before = getSettings().appPreviews?.[id]
  applySettingsAction({ type: 'app.preview.save', id, preview: { ...before, sessionId: source.sessionId, artifactId: source.artifactId, declined: kinds } })
}

/**
 * The user allowed a preview's server.ts all of Node: kept with the preview (Install carries it), and its child stopped,
 * so the next call starts it `system`, its packages' install scripts run first.
 */
export async function allowPreview(source: Extract<AppSource, { kind: 'artifact' }>) {
  const id = appKey(source)
  const before = getSettings().appPreviews?.[id]
  applySettingsAction({ type: 'app.preview.save', id, preview: { ...before, sessionId: source.sessionId, artifactId: source.artifactId, allowed: true } })
  forgetRefusals(source)
  await unloadServer(id)
}

// ---- what rendered apps report (for the agent's check_app) -------------------------------

const reports = new Map<string, AppReport>()
const waiters = new Set<() => void>()

export function setAppReport(key: string, report: AppReport) {
  reports.set(key, report)
  for (const wake of waiters) wake()
}

/** The app's report once it rendered after `since` and settled, or the latest one after `timeoutMs`. */
export async function settledReport(source: AppSource, since: number, timeoutMs: number): Promise<AppReport | undefined> {
  const key = appKey(source)
  const done = () => {
    const r = reports.get(key)
    return r && r.at >= since && r.settled
  }
  if (!done()) {
    await new Promise<void>((resolve) => {
      const wake = () => {
        if (!done()) return
        clearTimeout(timer)
        waiters.delete(wake)
        resolve()
      }
      const timer = setTimeout(() => {
        waiters.delete(wake)
        resolve()
      }, timeoutMs)
      waiters.add(wake)
    })
  }
  return reports.get(key)
}

/**
 * Shows a preview as `look` while `during` runs (check_app's render and picture), then as the user had it again. Told to
 * the window before the preview itself is shown, so the page lays out once.
 */
export async function withPreviewLook<T>(source: AppSource, look: PreviewLook, during: () => Promise<T>): Promise<T> {
  if (!look.width && !look.theme) return during()
  const key = appKey(source)
  appsHost().previewLook({ key, look })
  try {
    return await during()
  } finally {
    appsHost().previewLook({ key, look: null })
  }
}

/** A picture of the app where it shows in the app window. */
export async function captureApp(report: AppReport): Promise<Buffer | undefined> {
  if (!report.rect || report.rect.width < 2 || report.rect.height < 2) return undefined
  return appsHost().capture(report.rect)
}

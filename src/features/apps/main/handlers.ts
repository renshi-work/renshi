import type { ChatId } from '../../../shared/core/ids'
import { askAgent, type OwnPart } from './ask'
import type { Handlers } from '../../../shared/ipc-contract'
import type { AppKeyRequest, AppKeysResult, AppNoKey, AppsCalls } from '../shared'
import { appServer, appSql, buildApp, callAppServer, createInstallation, setAppReport, settingChoices, uninstallApp } from './apps'
import { readManifest } from './build/compile'
import { agentConnectors } from './connector/agent-connectors'
import { refreshConnector } from './connector/connector'
import { locateSessionFile, readPageFile, setFrameFiles, showPageFile } from './files/page-files'
import { applySettingsAction, appsHost, getSettings } from './host'
import { appDataDir, appFolder, fetchScope } from './keys/holders'
import { join } from 'node:path'
import { appFileUpload, openAppFile, saveAppFile, saveAppFiles } from './files/handed-files'
import { pageFiles } from './electron'
import { addAccount, changeAppKeys, checkAppKeys, describeAppKeys, removeAccount } from './keys/keys'
import {
  addRepository,
  appInstallStatus,
  checkUpdates,
  copyApp,
  downloadApp,
  editAppInSession,
  findAppsAt,
  includePublished,
  installAppFiles,
  listApps,
  listRepositories,
  manifestOf,
  publishApp,
  publishDraft,
  removeRepository,
  shareApp,
  shareOwners,
  updateApp
} from './marketplace/marketplace'
import { appFetch, appFetchDataUrl, NoKeyError } from './server/fetch'
import { pageFetchScope } from './server/server'
import { fetchWebPictures } from './server/web-pictures'
import { PICTURE_GRANT_USES } from '../shared/frame'
import { callFromPage, pageClosed, toolFromPage } from './page-calls'
import { testsRunEvent } from './testing'
import type { SessionAppItems } from './session-items'
import { appDir, discardDownload, downloadDir } from './sharing/folders'
import { appProjects, appSkills, installNameProblem, sourceSkills } from './skills'
import { watchPreviewNotifications } from './notification-sources'
import { appFrameUrl, rememberBuild } from './frames'
import { setShownPage } from './shown-page'
import { cancelWrite, writeForPage, type PageWriteHost } from './page-write'
import type { Track } from '../../../shared/core/telemetry-events'

/** What main's side of the apps contract needs from the sessions. */
export interface AppsHandlersHost {
  /** The check_app card waiting on these keys (`PermissionRequest.appKey`), in any chat; undefined when none waits any more. */
  pendingKeys(requestId: string): { request: AppKeyRequest; resolve(saved: boolean): void } | undefined
  /** The app items of the session the chat belongs to. */
  sessionApps(chatId: ChatId): SessionAppItems
  /** Usage the built-in feature sent before an included app took it over: counts only (`testsRunEvent`). */
  track: Track
  /** An item that is a file (SDK 1.4): an upload of the chat's session, attached to its next message; the upload's id. */
  attachFile(chatId: ChatId, file: { name: string; mimeType: string; data: Uint8Array }): Promise<string>
  /** SDK 1.6: a message of its own in that chat (`Chat.sendOwn`): queued while the agent works, the draft left alone. */
  sendOwn(chatId: ChatId, parts: OwnPart[]): Promise<void>
}

/** A page's request that needs a key not entered yet is answered `AppNoKey`, so Electron logs nothing for it. */
const keyed = <T>(asked: Promise<T>): Promise<T | AppNoKey> =>
  asked.catch((err: unknown) => {
    if (err instanceof NoKeyError) return { noKey: err.message }
    throw err
  })

/** Beside an app's database: the files it opened (`openFile`), each kept a day. */
const OPENED_FOLDER = 'opened'

/** Main's side of `window.api.apps`. */
export function appsHandlers(host: AppsHandlersHost): Handlers<AppsCalls> {
  return {
    build: async (source) => rememberBuild(source, await buildApp(source)),
    frameUrl: async (source, theme) => appFrameUrl(source, theme),
    frameFiles: (token, place) => setFrameFiles(token, place),
    readFile: (place, path) => readPageFile(place, path),
    locateFile: async (place, path) => locateSessionFile(place, path),
    showInFolder: async (place, path) => showPageFile(place, path),
    fetch: (source, request) => keyed(appFetch(request, pageFetchScope(source, fetchScope(source)))),
    fetchDataUrl: (source, request) => keyed(appFetchDataUrl(request, pageFetchScope(source, fetchScope(source)))),
    // SDK 1.6: the page's paste was checked by the frame's parent (`AppFrameHost`, on the user's act); main's limits here.
    webPictures: (_source, urls) => fetchWebPictures(Array.isArray(urls) ? urls.slice(0, PICTURE_GRANT_USES).map(String) : []),
    sql: (source, request) => appSql(source, request),
    call: async (source, name, args, from) => {
      const result = await callFromPage(source, name, args, from)
      const run = testsRunEvent(source, name, args)
      if (run) host.track('tests_run', run)
      return result
    },
    tool: (source, server, name, input, from) => toolFromPage(source, server, name, input, from),
    pageClosed: (page) => pageClosed(page),
    settingChoices: (source, id, project) => settingChoices(source, id, project),
    report: (key, report) => setAppReport(key, report),
    install: (sessionId, artifactId) => installAppFiles(sessionId, artifactId),
    status: (sessionId, artifactId) => appInstallStatus(sessionId, artifactId),
    createInstallation: (appId, options) => createInstallation(appId, options),
    nameProblem: async (appId, name, staged) => installNameProblem(name, staged ? downloadDir(appId, staged) : appDir(appId)) ?? null,
    skills: async () => appSkills(undefined, { icons: true }),
    appProjects: async () => appProjects(),
    sourceSkills: async (source) => sourceSkills(source),
    edit: (installationId, sessionId) => editAppInSession(installationId, sessionId),
    copy: (appId) => copyApp(appId),
    uninstall: (installationId) => uninstallApp(installationId),
    manifest: (appId) => manifestOf(appId),
    sourceManifest: (source) => readManifest(appFolder(source)),
    list: () => listApps(),
    repositories: () => listRepositories(),
    checkUpdates: () => checkUpdates(),
    findAt: (link) => findAppsAt(link),
    addRepository: (link) => addRepository(link),
    removeRepository: (id) => removeRepository(id),
    download: (appId) => downloadApp(appId),
    discardDownload: async (staged) => discardDownload(staged),
    update: (appId, keys) => updateApp(appId, keys),
    shareOwners: (project) => shareOwners(project),
    share: (appId, target, name) => shareApp(appId, target, name),
    publishDraft: (sessionId, artifactId) => publishDraft(sessionId, artifactId),
    publish: (sessionId, artifactId, news) => publishApp(sessionId, artifactId, news),
    includePublished: (sessionId, artifactId) => includePublished(sessionId, artifactId),
    checkKeys: (appId, typed, previewId, staged) => checkAppKeys(appId, typed, previewId, staged),
    describeKeys: (app, typed) => (typeof app === 'string' ? describeAppKeys(appDir(app), typed) : describeAppKeys(appFolder(app), typed, app)),
    changeKeys: (app, holderId, typed) => changeAppKeys(app, holderId, typed),
    answerKeys: (requestId, typed) => answerKeys(host, requestId, typed),
    removeView: async (installation, view) => applySettingsAction({ type: 'app.view.remove', installation, view }),
    refreshConnector: (holderId, server) => refreshConnector(holderId, server),
    agentConnectors: (holderId) => agentConnectors(holderId),
    watchPreviewNotifications: (holderId, version, showing) => watchPreviewNotifications(holderId, version, showing),
    // An item that is a file goes in as the file itself: an upload, made from its bytes alone.
    attachItem: async (chatId, object, started) =>
      object.file ? host.attachFile(chatId, appFileUpload(object.file)) : host.sessionApps(chatId).attach(chatId, object, started),
    saveFile: (_source, file) => saveAppFile(file, pageFiles),
    saveFiles: (_source, files) => saveAppFiles(files, pageFiles),
    openFile: (source, file) => openAppFile(file, join(appDataDir(source), OPENED_FOLDER), pageFiles),
    pageShown: (sessionId, page) => setShownPage(sessionId, page),
    // ---- SDK 1.6 (docs/architecture/mail-next-plan.md)
    // A: several accounts of one installation (`keys/keys.ts`).
    addAccount: (installationId, typed) => addAccount(installationId, typed),
    removeAccount: async (installationId, account) => {
      removeAccount(installationId, account)
      await tellAccountRemoved(installationId, account)
    },
    // B Ask agent: the item kept in the session (not in the draft), then the message with it and the words.
    ask: (chatId, object, prompt) => askAgent(host, chatId, object, prompt),
    // D1 writing help: the agents write (`AppsHost.write`), the answer so far goes out as `writeText`.
    write: (source, request, write) => writeForPage(pageWriteHost(), source, request, write),
    writeCancel: (write) => cancelWrite(write)
  }
}

/** What a page's `write` needs of the app: its manifest, its settings, the agents (through core). */
const pageWriteHost = (): PageWriteHost => ({
  manifest: (source) => readManifest(appFolder(source)),
  settings: getSettings,
  write: (request, options) => appsHost().write(request, options),
  writeText: (event) => appsHost().writeText(event)
})

/** A: the app drops what it kept of an account the user removed (`onAccountRemoved(account)` of its server.ts, if it has one). */
async function tellAccountRemoved(installationId: string, account: string) {
  const source = { kind: 'installation', installationId } as const
  try {
    if (typeof (await appServer(source))?.onAccountRemoved === 'function') await callAppServer(source, 'onAccountRemoved', [account])
  } catch (err) {
    console.warn(`onAccountRemoved of ${installationId}:`, err)
  }
}

/**
 * The card's Save (or Skip, null) for the keys check_app waits on: refused by the app's own check, they leave the card
 * up; accepted, they are saved to their holder and the agent goes on.
 */
async function answerKeys(host: AppsHandlersHost, requestId: string, typed: Record<string, string> | null): Promise<AppKeysResult> {
  const pending = host.pendingKeys(requestId)
  if (!pending) throw new Error('check_app is no longer waiting for this key.')
  // Kept as the card showed them: a manifest changed while the user typed changes nothing.
  const result: AppKeysResult = typed ? await changeAppKeys(pending.request.source, pending.request.holder, typed, pending.request.defs) : { ok: true }
  if (result.ok) pending.resolve(!!typed)
  return result
}

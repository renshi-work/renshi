import type { ChatId } from '../../../shared/core/ids'
import { defineContract } from '../../../shared/ipc-contract'
import type { WebPictureResult } from './frame'
import type {
  AgentConnectors,
  AppBuild,
  AppFetchRequest,
  AppFetchResponse,
  AppFilesResult,
  AppNoKey,
  AppInstallOptions,
  AppInstallStatus,
  AppKeyChecks,
  AppKeysResult,
  AppLinkResult,
  AppListing,
  AppManifest,
  AppObject,
  AppPublishDraft,
  AppPublishResult,
  AppReport,
  AppRepositoryInfo,
  AppShareOwners,
  AppShareResult,
  AppShareTarget,
  AppSource,
  AppSqlRequest,
  AppSqlResult,
  AppUpdateResult,
  AppSettingChoice,
  KeysDescription,
  PreviewLook,
  SourceSkills
} from './apps'
import type { AppSkill } from '../../skills/shared'
import type { WriteRequest } from '@renshi/app-sdk'
import type { AppAccountResult, AppInstallation, WriteOutcome } from './types'
import type { AppFile } from './files'

/** Which page calls its app's server.ts, as Renshi's window knows it: nothing the page says. */
export interface AppPageCall {
  /** An id of its frame. */
  page: string
  /** The session in whose tab it shows; none in the sidebar, full screen or Settings. */
  session?: string
}

/**
 * What the renderer asks of main about apps: `window.api.apps`. A running app's page (its build, `fetch` with its keys,
 * its database, its server.ts, what it reports for check_app), the Marketplace (listing, installing, updating, sharing,
 * publishing), keys and connectors, and an app's item handed to a chat. Apps never call these: `@renshi/app` does, bound
 * to the page's own source (its deprecated `api` refuses them, `frame/runtime/legacy-api.ts`).
 */
/** An app's page to open in a session's workspace, in a tab of its own (`renderer/pages/`). */
export interface AppPageRequest {
  installationId: string
  /** The app's path: `/issues/ENG-12`. */
  path: string
  /** The item's address on the web, when known: the tab's Copy link and Open in ‹default browser›. */
  url?: string
  /** What the tab is called until the page says (`setTitle`): a link's words. */
  name?: string
}

/** The app page on screen in a session's workspace: what the user means by "this one". */
export interface ShownAppPage {
  installationId: string
  path: string
  /** The page's own title: the service's words, untrusted for the agent. */
  title?: string
  url?: string
  /** SDK 1.6: what the page says it shows now (`useScreenContext`): one thing open, a selection, a search. */
  screen?: { kind: 'item' | 'selection' | 'search'; label: string; count?: number; query?: string; scope?: string }
}

/** Where a page shows: its app and, in a session's workspace, that session. Renshi's window says it, never the page. */
export interface PagePlace {
  source: AppSource
  sessionId?: string
}

export interface AppsCalls {
  /** Compiles an app (its preview, or an installation's version) and loads its server.ts. */
  build(source: AppSource): Promise<AppBuild>
  /** Where the app's page runs in a frame of its own (`renshi-app://`, docs/adr/0007): its origin serves that build. */
  frameUrl(source: AppSource, theme: 'dark' | 'light'): Promise<string>
  /** A frame's page starts at a place, named by the token its `fileUrl`s carry; null when it is gone. */
  frameFiles(token: string, place: PagePlace | null): void
  /** One of the app's text files (its `dataDir`, or its folder in the session), up to 1 MB. */
  readFile(place: PagePlace, path: string): Promise<string>
  /** A file or folder of the place's session, for its Files tab: relative to the session's folder. Refused outside it. */
  locateFile(place: PagePlace, path: string): Promise<{ path: string; folder: boolean }>
  /** Shows one of the app's files, or of its session's, in the file manager. */
  showInFolder(place: PagePlace, path: string): Promise<void>
  /** The app's `fetch`, made from main with its keys filled in (`AppNoKey` when one is not entered yet). */
  fetch(source: AppSource, request: AppFetchRequest): Promise<AppFetchResponse | AppNoKey>
  /** A picture behind the app's keys, as a `data:` URL. */
  fetchDataUrl(source: AppSource, request: AppFetchRequest): Promise<string | AppNoKey>
  /**
   * SDK 1.6: the pictures of the web a page's RichTextEditor was pasted (`pictures.web`), fetched once with main's limits
   * (`webPictures` op, on the user's act): no key, cookie or address of this computer or its network.
   */
  webPictures(source: AppSource, urls: string[]): Promise<WebPictureResult[]>
  /** A statement on the app's own SQLite database (its installation's, or its preview's). */
  sql(source: AppSource, request: AppSqlRequest): Promise<AppSqlResult>
  /** A function exported by the app's server.ts (runs in main). */
  call(source: AppSource, name: string, args: unknown[], from: AppPageCall): Promise<unknown>
  /** A tool of one of its own servers (`renshi.mcp`), as the page's: its input checked, never asking; what `run` gave. */
  tool(source: AppSource, server: string, name: string, input: unknown, from: AppPageCall): Promise<unknown>
  /** The page with this id is gone (`AppPageCall.page`). */
  pageClosed(page: string): void
  /** The choices of one of its settings whose list its server.ts gives (`"choices": "server"`), for a project when it is kept per project. */
  settingChoices(source: AppSource, id: string, project?: string): Promise<AppSettingChoice[]>
  /** What a rendered app saw (errors, requests, where it is): read by the agent's check_app. */
  report(key: string, report: AppReport): void
  /** "Install" / "Update" on a folder artifact holding an app: its files into `~/renshi/apps/you/<name>/`; the app's id, and the installations whose connector it brought. */
  install(sessionId: string, artifactId: string): Promise<AppFilesResult>
  status(sessionId: string, artifactId: string): Promise<AppInstallStatus>
  /** One more installation of an app (the install dialog). */
  createInstallation(appId: string, options: AppInstallOptions): Promise<AppInstallation>
  /** Why a new installation cannot have this name (its short name is taken, or a skill's would be); null when it can. `staged`: a download, looked at where it waits. */
  nameProblem(appId: string, name: string, staged?: string): Promise<string | null>
  /** The skills the installed apps bring, with their logos, the first to come first (Settings → Skills). */
  skills(): Promise<AppSkill[]>
  /** The projects each installation's skills are in, by its id: all for most apps, those with its views for one living in sessions only. */
  appProjects(): Promise<Record<string, string[]>>
  /** An app's skills for its Skills tab: an installation's, or a preview's. */
  sourceSkills(source: AppSource): Promise<SourceSkills>
  /**
   * "Edit with the agent": the app's latest published version (its installed files when it is not shared) as a folder
   * artifact of a session, its preview on a copy of the installation's data. Only for its owner (`AppListing.owner`).
   */
  edit(installationId: string, sessionId: string): Promise<{ artifactId: string }>
  /** "Make my own copy": the app's installations move to a copy of it that is the user's, with their data; the copy's id. */
  copy(appId: string): Promise<string>
  /** Removes an installation, its views, its data and its keys (the app's files stay). */
  uninstall(installationId: string): Promise<void>
  manifest(appId: string): Promise<AppManifest>
  /** The manifest of an app's files: a preview's (being built) or an installation's app. */
  sourceManifest(source: AppSource): Promise<AppManifest>
  /** Every app of the Marketplace; the `changed` event says when to ask again. */
  list(): Promise<AppListing[]>
  repositories(): Promise<AppRepositoryInfo[]>
  /** Looks for published versions now (it also does at launch and every four hours). */
  checkUpdates(): Promise<void>
  /** Add from link: the apps a link holds, nothing of them run or kept. */
  findAt(link: string): Promise<AppLinkResult>
  addRepository(link: string): Promise<void>
  removeRepository(id: string): Promise<void>
  /**
   * Install, before its first installation: a shared app's latest version, staged apart until `createInstallation` takes
   * it (`staged`) or `discardDownload` drops it; undefined when there is nothing to download.
   */
  download(appId: string): Promise<string | undefined>
  /** The install dialog closed without installing: the download goes. */
  discardDownload(staged: string): Promise<void>
  /** Update, for every installation or none. `keys`: those the new version asks for, for each installation without them. */
  update(appId: string, keys?: Record<string, string>): Promise<AppUpdateResult>
  /** Share…, in a new repository: whose. `project`: the one the user works in. Null when not signed in to GitHub. */
  shareOwners(project?: string): Promise<AppShareOwners | null>
  /** `name`: the name the user sees it under, published as the app's (default: its manifest's). */
  share(appId: string, target: AppShareTarget, name?: string): Promise<AppShareResult>
  publishDraft(sessionId: string, artifactId: string): Promise<AppPublishDraft>
  publish(sessionId: string, artifactId: string, news: string): Promise<AppPublishResult>
  /** "Include it with the agent": puts the other owner's version within the agent's reach; what to ask it. */
  includePublished(sessionId: string, artifactId: string): Promise<string>
  /** Runs the app's own check on the keys typed, over those its preview holds (`previewId`, its first Install); `staged`: a download, checked where it waits. Nothing is saved. */
  checkKeys(appId: string, typed: Record<string, string>, previewId?: string, staged?: string): Promise<AppKeyChecks>
  /**
   * The app's own word on its key fields (server.ts's `describeKeys`) for the plain values typed so far; before a site
   * key holds an address, the site keys alone. `app`: an installed app's id or the files being built. Null when it has none.
   */
  describeKeys(app: string | AppSource, typed: Record<string, string>): Promise<KeysDescription | null>
  /**
   * Changes a holder's keys (an installation's, or a preview's before its first Install) once the app's check accepts them
   * with those it keeps. `app`: whose keys and check, an installed app's id or the files being built.
   */
  changeKeys(app: string | AppSource, holderId: string, typed: Record<string, string>): Promise<AppKeysResult>
  /** The card's Save for the keys check_app waits on: saved (the card closes) or refused (it stays); null skips them. */
  answerKeys(requestId: string, typed: Record<string, string> | null): Promise<AppKeysResult>
  /** Removes one view of an installation. */
  removeView(installationId: string, viewId: string): Promise<void>
  /** Lists the tools of one of the app's servers again, or of all that are on (Try again, a key change); the holder's `connectors` are updated (an installation's, or a preview's). */
  refreshConnector(holderId: string, server?: string): Promise<void>
  /** By server, per agent: its own connector to the same service as the holder's (an installation's, or a preview's), if it has one working. */
  agentConnectors(holderId: string): Promise<AgentConnectors>
  /**
   * A preview's pane is up at an artifact `version` (`showing` its Notifications tab: checked now, then at the app's
   * pace), or gone (`version` null). The previews' notifications center follows it (`window.api.notifications.previewState`).
   */
  watchPreviewNotifications(holderId: string, version: string | null, showing: boolean): void
  /** Attaches an app's item (dropped, "Attach to chat", Start session) to the chat's next message: the new attachable's id. */
  attachItem(chatId: ChatId, object: AppObject, started?: boolean): Promise<string>
  /**
   * SDK 1.4's files, asked on the user's press in the app's page (`AppFrameHost`): `saveFile` in Renshi's Save dialog
   * (false when cancelled), `saveFiles` in a folder the user picks, none written over; `openFile` in the computer's app
   * for its kind, documents and pictures only, from a copy in the app's data folder.
   */
  saveFile(source: AppSource, file: AppFile): Promise<boolean>
  saveFiles(source: AppSource, files: AppFile[]): Promise<boolean>
  openFile(source: AppSource, file: AppFile): Promise<void>
  /** The app page on screen in a session's workspace changed; null when none is (the agent's `current_app_page` reads it). */
  pageShown(sessionId: string, page: ShownAppPage | null): void
  // ---- SDK 1.6 (docs/architecture/mail-next-plan.md)
  /** A: one more account of an installation (its manifest's `accounts`), once the app's check accepts the keys typed; a label already there is refused. */
  addAccount(installationId: string, typed: Record<string, string>): Promise<AppAccountResult>
  /** A: removes an account (the first, `1`: the set's flat keys cleared): its keys leave the keychain, server.ts hears `onAccountRemoved`. */
  removeAccount(installationId: string, account: string): Promise<void>
  /** B: Ask agent's words, with the item (none: the words alone), sent in that chat on their own (`Chat.sendOwn`): the draft's attachments stay. */
  ask(chatId: ChatId, object: AppObject | null, prompt: string): Promise<void>
  /** D: the writing help for an app with `write`, as `write` (the frame op's id): the answer so far comes as `writeText`. */
  write(source: AppSource, request: WriteRequest, write: string): Promise<WriteOutcome>
  /** D: that `write` is no longer wanted. */
  writeCancel(write: string): void
}

export interface AppsEvents {
  /** The Marketplace changed (an update found, under way or done): `list` and `repositories` again. */
  changed: Record<string, never>
  /** An app's database changed (`appKey`): its pages read it again. */
  data: { key: string }
  /** The agent opens pages (`open_app_page`): a tab each in the session's workspace, the first one shown. */
  openPages: { sessionId: string; pages: AppPageRequest[] }
  /**
   * An agent's call through an installation's connector ended. `wrote`: not a read-only tool, so the installation's pages
   * on screen ask again. `links`: the app's items its answer names by address; a link to one opens in this installation.
   */
  connectorUsed: { installationId: string; wrote: boolean; links: string[] }
  /** check_app shows an app being built (`appKey`) at a width or in a theme of its own, until null gives it back. */
  previewLook: { key: string; look: PreviewLook | null }
  /** D (SDK 1.6): the answer so far of a `write`. */
  writeText: { write: string; text: string }
}

export const appsContract = defineContract<AppsCalls, AppsEvents>('apps', {
  calls: {
    build: 'invoke',
    frameUrl: 'invoke',
    frameFiles: 'send',
    readFile: 'invoke',
    locateFile: 'invoke',
    showInFolder: 'invoke',
    fetch: 'invoke',
    fetchDataUrl: 'invoke',
    webPictures: 'invoke',
    sql: 'invoke',
    call: 'invoke',
    tool: 'invoke',
    pageClosed: 'send',
    settingChoices: 'invoke',
    report: 'send',
    install: 'invoke',
    status: 'invoke',
    createInstallation: 'invoke',
    nameProblem: 'invoke',
    skills: 'invoke',
    appProjects: 'invoke',
    sourceSkills: 'invoke',
    edit: 'invoke',
    copy: 'invoke',
    uninstall: 'invoke',
    manifest: 'invoke',
    sourceManifest: 'invoke',
    list: 'invoke',
    repositories: 'invoke',
    checkUpdates: 'invoke',
    findAt: 'invoke',
    addRepository: 'invoke',
    removeRepository: 'invoke',
    download: 'invoke',
    discardDownload: 'invoke',
    update: 'invoke',
    shareOwners: 'invoke',
    share: 'invoke',
    publishDraft: 'invoke',
    publish: 'invoke',
    includePublished: 'invoke',
    checkKeys: 'invoke',
    describeKeys: 'invoke',
    changeKeys: 'invoke',
    answerKeys: 'invoke',
    removeView: 'invoke',
    refreshConnector: 'invoke',
    agentConnectors: 'invoke',
    watchPreviewNotifications: 'send',
    attachItem: 'invoke',
    saveFile: 'invoke',
    saveFiles: 'invoke',
    openFile: 'invoke',
    pageShown: 'send',
    addAccount: 'invoke',
    removeAccount: 'invoke',
    ask: 'invoke',
    write: 'invoke',
    writeCancel: 'send'
  },
  events: { changed: true, data: true, openPages: true, connectorUsed: true, previewLook: true, writeText: true }
})

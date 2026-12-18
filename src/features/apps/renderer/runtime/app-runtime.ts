import type { StartSessionOptions } from '@renshi/app-sdk'
import { appKey, problemCount, type AppFile, type AppItemData, type AppNoKey, type AppObject, type AppPageCall, type PagePlace, type AppSource } from '../../shared'
import type { ChatId } from '../../../../shared/core/ids'
import type { Project } from '../../../../shared/core/projects'
import type { FrameAttached } from '../../shared/frame'
import type { LegacyApiEvent, LegacyApiHost } from '../../frame/runtime/legacy-api'
import type { RenshiSession } from '../../frame/runtime/page-link'
import { composeSkill, type ComposeChat } from '../skills/compose-skill'
import { applySettings, readSettings } from '@/hooks/use-settings'
import { appViewActions, CHANGE_KEY_TARGET } from '../views/app-views'
import { openAccountDialog } from '../install/AccountDialog'
import { appsClient, changesClient } from '../client'
import { sessionChannel } from '@/commands/session-channel'
import { homeDir, projectsClient, sessionsClient, settingsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

/**
 * Renshi's side of a running app: what core hands the apps (sessions, projects, actions) and the calls a page makes, bound
 * to its app (`appActions`), which the parent of a page in its own frame (host/frame-host.ts) runs for it.
 */

export type { RenshiSession }

/** What a view can ask of Renshi itself; App provides them (`setViewActions`). */
export interface ViewActions {
  /**
   * A new session in `project`, else in the one the user picks (undefined when dismissed). Its first message, written
   * in the composer (or sent at once with `send`): the item's pill when there is one, then `prompt`. Its id once it exists.
   */
  start(objects: AppObject[], options: StartSessionOptions): Promise<string | undefined>
  open(sessionId: string): void
  /** The chat on screen, and the way into its message box, before what is typed there (`composeSkill`). */
  chat(): ComposeChat | null
  write(chat: ChatId, text: string): void
  /** Shows that chat: its session opens on it, the caret in its composer. */
  openChat(chat: ChatId): void
  /**
   * Into a chat: the one given, else the one on screen; `'new'`, or none on screen, starts a session with it (`start`).
   * The chat it went into (`shown`: it is on screen; else nothing moved), undefined when it went into none.
   */
  attach(object: AppObject, chat?: ChatId | 'new'): Promise<FrameAttached | undefined>
}

let actions: ViewActions | null = null
let sessions: RenshiSession[] = []
const sessionListeners = new Set<() => void>()
let projects: Project[] = []
const projectListeners = new Set<() => void>()

export function setViewActions(next: ViewActions) {
  actions = next
}
/** For Renshi's own screens that hand over an app's item (Notifications). */
export const viewActions = () => actions

/** The app's sessions, for views' useLinkedSessions. */
export function setViewSessions(list: RenshiSession[]) {
  if (list === sessions) return
  sessions = list
  for (const l of sessionListeners) l()
}

const subscribeSessions = (listener: () => void) => {
  sessionListeners.add(listener)
  return () => sessionListeners.delete(listener)
}

/** Renshi's sessions as App gave them, for Renshi's own app screens (Edit with the agent): subscribe and read. */
export const renshiSessions = { subscribe: (listener: () => void) => subscribeSessions(listener), get: () => sessions }

/** The app's projects, for views' useProjects. */
export function setViewProjects(list: Project[]) {
  if (list === projects) return
  projects = list
  for (const l of projectListeners) l()
}

const subscribeProjects = (listener: () => void) => {
  projectListeners.add(listener)
  return () => projectListeners.delete(listener)
}

/** Renshi's projects as App gave them: subscribe and read. */
export const renshiProjects = { subscribe: (listener: () => void) => subscribeProjects(listener), get: () => projects }

/**
 * The item as it crosses to Renshi: what the app gave, and where it comes from (Renshi names the app and the session its
 * page shows in, `sessionId`, never the page). A file's name, type and bytes only: main makes it an upload (SDK 1.4).
 */
export function appObject(item: AppItemData, source: AppSource, sessionId?: string): AppObject {
  const { title, id, key, kind, meta, text, url, path, files, image, problems, file, set } = item
  return {
    title,
    text,
    ...(id && { id }),
    ...(key && { key }),
    ...(kind && { kind }),
    ...(meta && { meta }),
    ...(url && { url }),
    ...(path && { path }),
    ...(files?.length && { files }),
    ...(image && { image }),
    ...(problemCount(problems) && { problems: problemCount(problems) }),
    ...(file && { file: fileOf(file) }),
    // SDK 1.6: a selection or a search (checked by `shared/frame.ts` when it came from a page).
    ...(set && { set }),
    source,
    ...(sessionId && { sessionId })
  }
}

/** A page's file, its own fields only. */
export const fileOf = ({ name, type, data }: AppFile): AppFile => ({ name, data, ...(type && { type }) })

/** What `legacyApi`'s kept reads call: core's clients. */
export function legacyHost(refused: (message: string) => void): LegacyApiHost {
  return {
    homeDir: homeDir(),
    listProjects: () => projectsClient.list(),
    listSessions: () => sessionsClient.list(),
    getSettings: () => settingsClient.get(),
    gitStatus: (sessionId) => changesClient.status(sessionId),
    defaultBase: (path, branch) => projectsClient.defaultBase(path, branch),
    checkedOut: (path) => projectsClient.checkedOut(path),
    hasCommits: (path) => projectsClient.hasCommits(path),
    branches: (path) => projectsClient.branches(path),
    on: (cb: (e: LegacyApiEvent) => void) => {
      const offs = [
        settingsClient.on('changed', ({ settings }) => cb({ type: 'settings', settings })),
        projectsClient.on('changed', ({ projects }) => cb({ type: 'projects', projects })),
        sessionsClient.on('meta', ({ meta }) => cb({ type: 'meta', meta })),
        sessionsClient.on('deleted', ({ sessionId }) => cb({ type: 'deleted', sessionId })),
        appsClient.on('changed', () => cb({ type: 'apps' })),
        appsClient.on('data', ({ key }) => cb({ type: 'app-data', key }))
      ]
      return () => offs.forEach((off) => off())
    },
    refused
  }
}

/** Main answers a key not entered yet (`AppNoKey`) rather than throwing it: the page's fetch throws it as before. */
function keyed<T>(answer: T | AppNoKey): T {
  if (typeof answer === 'object' && answer !== null && 'noKey' in answer) throw new Error(answer.noKey)
  return answer
}

/**
 * What a page asks of Renshi, as `source` (never a source the page names): main's calls, Renshi's actions, the installation's
 * views and settings page. A preview has no views and no settings page. `sessionId`: the session whose workspace shows the page;
 * `page`: the frame's id for main, whose server.ts calls end with it.
 */
export function appActions(source: AppSource, sessionId?: string, page: string = crypto.randomUUID()) {
  const builtIn = source.kind === 'artifact' ? source.sessionId : undefined
  const place: PagePlace = { source, ...(sessionId && { sessionId }) }
  const from: AppPageCall = { page, ...(sessionId && { session: sessionId }) }
  const installationId = source.kind === 'installation' ? source.installationId : undefined
  return {
    fetch: async (request: Parameters<typeof appsClient.fetch>[1]) => keyed(await appsClient.fetch(source, request)),
    fetchDataUrl: async (request: Parameters<typeof appsClient.fetchDataUrl>[1]) => keyed(await appsClient.fetchDataUrl(source, request)),
    webPictures: (urls: string[]) => appsClient.webPictures(source, urls),
    sql: (request: Parameters<typeof appsClient.sql>[1]) => appsClient.sql(source, request),
    call: (name: string, args: unknown[]) => appsClient.call(source, name, args, from),
    tool: (server: string, name: string, input: unknown) => appsClient.tool(source, server, name, input, from),
    report: (report: Parameters<typeof appsClient.report>[1]) => appsClient.report(appKey(source), report),
    startSession: (item: AppItemData | null, options: StartSessionOptions) =>
      actions?.start(item ? [appObject(item, source, sessionId)] : [], options) ?? Promise.resolve(undefined),
    composeSkill: (skill: string, text?: string) =>
      composeSkill(
        {
          chat: () => actions?.chat() ?? null,
          sourceSkills: (of) => appsClient.sourceSkills(of),
          settings: readSettings,
          write: (chat, words) => actions?.write(chat, words)
        },
        source,
        skill,
        text
      ),
    openSession: (id: string, chat?: string) => (chat ? actions?.openChat(chat as ChatId) : actions?.open(id)),
    /** The chat it went into, null when none (a session started with it, or no chat). */
    attach: async (item: AppItemData, chat?: string): Promise<FrameAttached | null> =>
      (await actions?.attach(appObject(item, source, sessionId), chat as ChatId | 'new' | undefined)) ?? null,
    /** `path`: the page it shows moved (its app's link to it changed with its name). */
    renameView: async (id: string, name: string, path?: string) => {
      if (!installationId || !name.trim()) return
      const view = (await settingsClient.get()).apps.find((a) => a.id === installationId)?.views.find((v) => v.id === id)
      if (view) await applySettings({ type: 'app.view.save', installation: installationId, view: { ...view, name, ...(path && { path }) } })
    },
    removeView: async (id: string) => {
      if (installationId) await applySettings({ type: 'app.view.remove', installation: installationId, view: id })
    },
    openAppSettings: () => {
      // Where its key is changed: the page, its Change key dialog open (SDK 1.4).
      if (installationId) appViewActions()?.settings(installationId, CHANGE_KEY_TARGET)
    },
    /** SDK 1.6: Renshi's account dialog (`install/AccountDialog.tsx`), an installation's only: a preview has its keys alone. */
    openAccount: (options: { account?: string; remove?: boolean }): Promise<string | null> =>
      installationId ? openAccountDialog({ installationId, ...options }) : Promise.resolve(null),
    readFile: (path: string) => appsClient.readFile(place, path),
    /** In the Files tab of the session the page shows in. */
    showInFiles: async (path: string, line?: number) => {
      const found = await appsClient.locateFile(place, path)
      if (sessionId) sessionChannel.post(sessionId, { kind: 'open-file', path: found.path, ...(found.folder ? { folder: true } : line && { line }) })
    },
    showInFolder: (path: string) => appsClient.showInFolder(place, path),
    openUrl: (url: string) => report(systemClient.openExternal(url), 'Could not open the link'),
    // SDK 1.4's files: main writes them where the user picks, or opens a copy (`main/files/handed-files.ts`).
    saveFile: (file: AppFile) => appsClient.saveFile(source, fileOf(file)),
    saveFiles: (files: AppFile[]) => appsClient.saveFiles(source, files.map(fileOf)),
    openFile: (file: AppFile) => appsClient.openFile(source, fileOf(file)),
    /** The project of the session a preview is built in. */
    currentProject: () => (builtIn ? sessions.find((s) => s.id === builtIn)?.project : undefined)
  }
}

/** The storage key of an app's `useViewState` value (Renshi's localStorage, kept across launches). */
export const viewStateKey = (key: string, name: string) => `renshi:app:${key}:${name}`

import type { PageSession, StartSessionOptions } from '@renshi/app-sdk'
import type { AppFetchRequest, AppFetchResponse, AppItemData, AppReport, AppSettingValue, AppSqlRequest, AppView, SessionAppItem } from '../../shared'
import type { Project } from '../../../../shared/core/projects'
import type { LegacyApiHost } from './legacy-api'
import type { QueryCache } from './query-cache'

/**
 * A session as the apps read it: what App hands over (`setViewSessions`) of core's `SessionMeta`, its status worked out
 * there (`sessionStatus`). Named by its shape: shared/core/sessions reaches every feature's types.
 */
export interface RenshiSession {
  id: string
  title: string
  project: string
  createdAt: number
  updatedAt: number
  appItems?: SessionAppItem[]
  /** The most urgent of its open chats': one at work, else one stopped with an error. */
  status: 'idle' | 'running' | 'error'
  /** An agent waits on an approval or a question. */
  waiting: boolean
  unread: boolean
}

/** A view an app asks Renshi to add (its Add view dialog, filled in). */
export type ViewDraft = Pick<AppView, 'name' | 'path'> & Partial<Pick<AppView, 'place'>>

/**
 * Everything `@renshi/app` (`app-runtime.ts`) asks of Renshi, for one running app, given in the app's own frame by
 * `frame-link.ts`: ops over the frame's port, which the parent binds to the frame's app (`renderer/host/frame-host.ts`).
 * So the page never names the app it acts as. The `use*` members are hooks: a page calls them while it renders.
 */
export interface PageLink {
  /** The app (`appKey`): a session's items are the page's own when they come `from` it. */
  readonly appKey: string

  // ---- Renshi's state
  useSessions(): RenshiSession[]
  useProjects(): Project[]
  /** The installation's views (none for a preview). */
  useViews(): AppView[]
  useChatOnScreen(): boolean
  /** The open chats `AttachToChatMenuItem` lists. */
  useChats(): { id: string; name: string }[]
  /** The project of the session a preview is built in. */
  currentProject(): string | undefined
  /** A setting Renshi draws: its value here (a switch: on or off), undefined while nothing is set. */
  useSetting(id: string): AppSettingValue | undefined
  /** The session whose tab shows the page, for an app with `"session": true`. */
  useSession(): PageSession | undefined

  // ---- calls, made as the app
  fetch(request: AppFetchRequest): Promise<AppFetchResponse>
  fetchDataUrl(request: AppFetchRequest): Promise<string>
  sql(request: AppSqlRequest): Promise<unknown>
  call(name: string, args: unknown[]): Promise<unknown>
  /** A tool of one of the app's own servers. */
  tool(server: string, name: string, input: unknown): Promise<unknown>
  report(report: AppReport): void
  startSession(item: AppItemData | null, options: StartSessionOptions): Promise<string | undefined>
  openSession(id: string): void
  composeSkill(skill: string, text?: string): Promise<'written' | 'off' | undefined>
  attach(item: AppItemData, chat?: string): void
  addView(view: ViewDraft): void
  renameView(id: string, name: string, path?: string): Promise<void>
  removeView(id: string): Promise<void>
  openAppSettings(): void
  openVariables(names: string[], environment?: string): void
  openEnvironments(): void
  openUrl(url: string): void
  /** Where the page finds one of the app's files, in its own origin. */
  fileUrl(path: string): string
  readFile(path: string): Promise<string>
  openFile(path: string, line?: number): Promise<void>
  showInFolder(path: string): Promise<void>
  setCount(count: number | undefined): void
  setTitle(title: string | undefined): void
  /** An item's drag starts: what the message box reads at the drop. */
  dragStart(item: AppItemData, data: DataTransfer): void
  dragEnd(): void

  // ---- state kept with Renshi
  /** A `useViewState` value: undefined when none was saved. */
  readViewState(name: string): { value: unknown } | undefined
  writeViewState(name: string, value: unknown): void
  /** The app's other running pages' `useStored` writes; returns the stop. */
  hearStored(listener: (name: string, value: unknown) => void): () => void
  /** A `useStored` write, for every page of the app that hears (`self` when none does yet). */
  publishStored(name: string, value: unknown, self: (name: string, value: unknown) => void): void
  /** The app's database changed (any of its pages, its server.ts, the agent). */
  onData(listener: () => void): () => void
  /** SDK 1.1's keyed answers for this build, shared with the app's other pages. */
  queries(build: string): QueryCache
  /** What `api` (deprecated) reads; `refused` puts a refusal in the page's report. */
  legacy(refused: (message: string) => void): LegacyApiHost
}

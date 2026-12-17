import type { StartSessionOptions } from '@renshi/app-sdk'
import type { AppFetchRequest, AppFetchResponse, AppFile, AppItemData, AppReport, AppSqlRequest, AppView, SessionAppItem } from '../../shared'
import type { Project } from '../../../../shared/core/projects'
import type { FrameAttached, FrameChat } from '../../shared/frame'
import type { PageCommands } from '../commands'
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
  /** The chats in progress `AttachToChatButton` and `AttachToChatMenuItem` list, the one on screen first. */
  useChats(): FrameChat[]
  /** The project of the session a preview is built in. */
  currentProject(): string | undefined

  // ---- calls, made as the app
  fetch(request: AppFetchRequest): Promise<AppFetchResponse>
  fetchDataUrl(request: AppFetchRequest): Promise<string>
  sql(request: AppSqlRequest): Promise<unknown>
  call(name: string, args: unknown[]): Promise<unknown>
  report(report: AppReport): void
  startSession(item: AppItemData | null, options: StartSessionOptions): Promise<string | undefined>
  /** `chat`: that chat of it, activated. */
  openSession(id: string, chat?: string): void
  /** Into the chat named, else the one on screen; `'new'` or neither starts a session. The chat it went into, else null. */
  attach(item: AppItemData, chat?: string): Promise<FrameAttached | null>
  addView(view: ViewDraft): void
  renameView(id: string, name: string, path?: string): Promise<void>
  removeView(id: string): Promise<void>
  openAppSettings(): void
  openUrl(url: string): void
  /** SDK 1.4's files: saved where the user picks, or opened in the computer's app (each on the user's press). */
  /** The user's press taken now for a file the page is still fetching: a grant the file op then names. */
  filePress(): Promise<string>
  saveFile(file: AppFile, grant?: string): Promise<boolean>
  saveFiles(files: AppFile[], grant?: string): Promise<boolean>
  openFile(file: AppFile, grant?: string): Promise<void>
  setCount(count: number | undefined): void
  setTitle(title: string | undefined): void
  /** An item's drag starts: what the message box reads at the drop. */
  dragStart(item: AppItemData, data: DataTransfer): void
  dragEnd(): void
  /** `useCommands`' declarations (SDK 1.3), kept with their `run`s; Renshi lists and runs them, `keys.ts` matches their keys. */
  readonly commands: PageCommands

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

import type { AccountDialogOptions, AppAccountInfo, PageSession, StartSessionOptions, WriteRequest } from '@renshi/app-sdk'
import type { AppFetchRequest, AppFetchResponse, AppFile, AppItemData, AppReport, AppSettingValue, AppSqlRequest, AppView, SessionAppItem, WriteOutcome } from '../../shared'
import type { WriteUse } from './writes'
import type { Project } from '../../../../shared/core/projects'
import type { FrameAsked, FrameAttached, FrameChat } from '../../shared/frame'
import type { PageCommands } from '../commands'
import type { PageScreen } from '../screen'
import type { LegacyApiHost } from './legacy-api'
import type { QueryCache } from './query-cache'
import type { ChatPageLink } from './tool-call'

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
  /** A setting Renshi draws: its value here (a switch: on or off), undefined while nothing is set. */
  useSetting(id: string): AppSettingValue | undefined
  /** The session whose tab shows the page, for an app with `"session": true`. */
  useSession(): PageSession | undefined
  /** SDK 1.6: the installation's accounts (manifest `accounts`), never a secret. */
  useAccounts(): AppAccountInfo[]

  // ---- calls, made as the app
  fetch(request: AppFetchRequest): Promise<AppFetchResponse>
  fetchDataUrl(request: AppFetchRequest): Promise<string>
  sql(request: AppSqlRequest): Promise<unknown>
  call(name: string, args: unknown[]): Promise<unknown>
  /** A tool of one of the app's own servers. */
  tool(server: string, name: string, input: unknown): Promise<unknown>
  report(report: AppReport): void
  startSession(item: AppItemData | null, options: StartSessionOptions): Promise<string | undefined>
  /** `chat`: that chat of it, activated. */
  openSession(id: string, chat?: string): void
  /** Into the chat named, else the one on screen; `'new'` or neither starts a session. The chat it went into, else null. */
  attach(item: AppItemData, chat?: string): Promise<FrameAttached | null>
  composeSkill(skill: string, text?: string): Promise<'written' | 'off' | undefined>
  addView(view: ViewDraft): void
  renameView(id: string, name: string, path?: string): Promise<void>
  removeView(id: string): Promise<void>
  openAppSettings(): void
  /** SDK 1.6: Renshi's account dialog (only on the user's press): the account's id, null when cancelled. */
  openAccount(options: AccountDialogOptions): Promise<string | null>
  openVariables(names: string[], environment?: string): void
  openEnvironments(): void
  openUrl(url: string): void
  /** Where the page finds one of the app's files, in its own origin. */
  fileUrl(path: string): string
  readFile(path: string): Promise<string>
  /** A file or folder of the session, in its Files tab. */
  showInFiles(path: string, line?: number): Promise<void>
  showInFolder(path: string): Promise<void>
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
  /**
   * SDK 1.6's writing help, as main answers it (`apps.write`): `onText` hears the answer so far, `signal` cancels it.
   * Rejects only when the op could not be sent or was refused as malformed.
   */
  write(request: WriteRequest, options: { signal?: AbortSignal; onText?: (html: string) => void }): Promise<WriteOutcome>
  /** What the user did with the latest text `write` gave (for Renshi's counts, never the text): `writes.ts`. */
  writeOutcome(outcome: WriteUse): void
  /** `useCommands`' declarations (SDK 1.3), kept with their `run`s; Renshi lists and runs them, `keys.ts` matches their keys. */
  readonly commands: PageCommands
  /** SDK 1.6: what the page shows now (`useScreenContext`), kept with its `item`; Renshi asks for the item when taken. */
  readonly screen: PageScreen
  /** SDK 1.6: Renshi's Ask agent box over the page, with the item (none: the screen context's) and words; where it went. */
  ask(item?: AppItemData, prompt?: string): Promise<FrameAsked | null>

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

  // ---- SDK 1.6
  /** C: a page shown in a chat for its app's own tool's call (`useToolCall`, `chat`, `useChatWorking`); absent: none. */
  readonly chatPage?: ChatPageLink
}

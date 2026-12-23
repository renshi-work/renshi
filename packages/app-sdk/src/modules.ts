import type { ComponentType, DragEvent, ReactNode } from 'react'
import type { AppMcp } from './session'
import type {
  AccountDialogOptions,
  AppAccountInfo,
  AskAgentOptions,
  AskAgentResult,
  AppFile,
  AppItemData,
  AttachToChatButtonProps,
  AppViewInfo,
  LinkedSession,
  PageSession,
  PageChat,
  PageCommandGroup,
  PageToolCall,
  ProjectInfo,
  QueryOptions,
  QueryState,
  RunResult,
  SettingValue,
  SqlParams,
  StartSessionOptions,
  ScreenContext,
  ViewDraft,
  ViewSession,
  WriteOptions,
  WriteRequest,
  WriteResult
} from './types'

/**
 * The modules Renshi gives an installed app's pages, as interfaces (`@renshi/server`, Node only, is in server.ts): Renshi builds
 * each `satisfies` its interface, and host-modules.d.ts declares `@renshi/ui`, `@renshi/app` (and its old name `@renshi/inbox`)
 * for apps from them. Their names are frozen per major in api/v<major>.json.
 */

/** cn() of shadcn: class names joined, Tailwind conflicts resolved. */
export type ClassValue = string | number | bigint | null | boolean | undefined | ClassValue[] | { [name: string]: unknown }

type ToastMessage = ReactNode | (() => ReactNode)
type ToastId = string | number
/** sonner's toast(), as @renshi/ui gives it. */
export interface Toast {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- sonner's options, many and optional
  (message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  success(message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  error(message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  info(message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  warning(message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  message(message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  loading(message: ToastMessage, options?: any): ToastId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  promise<T>(promise: Promise<T> | (() => Promise<T>), options?: any): unknown
  dismiss(id?: ToastId): ToastId
}

/**
 * `@renshi/ui`: Renshi's shadcn/ui components with its theme, and a few of its own (MarkdownContent, StatusDot, ViewLayout,
 * AppToolbar). The names are api/v1.json's `@renshi/ui`; host-modules.d.ts types each one.
 */
export interface UiModule {
  cn(...inputs: ClassValue[]): string
  toast: Toast
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- sonner's props
  Toaster: ComponentType<any>
  readonly [name: string]: unknown
}

/** `@renshi/app`'s `db`: the installation's own SQLite database (table `vqa_kv` holds `useStored`). */
export interface AppDatabase {
  query<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>
  run(sql: string, params?: SqlParams): Promise<RunResult>
  exec(sql: string): Promise<void>
}

/** Props that make an element draggable onto a chat's message box. */
export interface DraggableProps {
  draggable: boolean
  onDragStart(event: DragEvent): void
  onDragEnd(): void
  /** Marks the element for Renshi's item highlight (Settings → Appearance): spread the props whole, or first then override. */
  readonly 'data-renshi-item'?: ''
}

/** `server.name(...args)`: a function exported by the app's server.ts, run in Renshi's main process; JSON in and out. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- whatever server.ts returns
export type AppServerCalls = { readonly [name: string]: (...args: any[]) => Promise<any> }

/** `@renshi/app` (also `@renshi/inbox`): what an app's pages get from Renshi besides components. */
export interface AppModule {
  /** The browser's fetch, made by Renshi's main process with the installation's keys filled in (`{{NAME}}`); no CORS. */
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>
  /** A picture only the app's keys open, as a `data:` URL for an `<img>`. */
  fetchDataUrl(url: string, init?: Pick<RequestInit, 'headers'>): Promise<string>
  /**
   * Runs `load` now, again when `deps` change, on reload() and on Reload in Renshi's row. With `options.key` (SDK 1.1) the
   * answer is kept for the installation's pages: shown at once, asked again quietly.
   */
  useQuery<T>(load: () => Promise<T>, deps?: unknown[], options?: QueryOptions): QueryState<T>
  /** Like useState, kept for this view across launches. */
  useViewState<T>(name: string, initial: T): [T, (value: T) => void]
  /** A number that changes on Reload in Renshi's row. */
  useRefresh(): number
  /** A new session, its first message the item's pill then `prompt`; resolves to its id (undefined when none started). */
  startSession(item: AppItemData | null, options?: StartSessionOptions): Promise<string | undefined>
  openSession(id: string): void
  /**
   * SDK 1.5: writes the call of one of the app's own skills (`skills/<name>/`), then `text`, in the message box of the
   * chat on screen, before what is typed there. Never sent: the user does. Only from the user's press. `'off'` when the
   * chat's agent does not get the skill (turned off in Settings); undefined without a chat on screen.
   */
  composeSkill(name: string, options?: { text?: string }): Promise<'written' | 'off' | undefined>
  /** `<div {...draggable(issue)}>`. */
  draggable(item: AppItemData): DraggableProps
  /**
   * Into the chat given, else the one on screen; with none on screen (or `'new'`, SDK 1.3) a new session starts with it.
   * Into a chat not on screen the page stays, and a toast names the chat with Open.
   */
  attachToChat(item: AppItemData, chat?: string): void
  /** "Attach to chat" for a DropdownMenu: one item, or a submenu of "New session" and the chats in progress. */
  AttachToChatMenuItem: ComponentType<{ object: AppItemData }>
  /**
   * "Attach to chat" as a button (SDK 1.3): with no chat in progress it starts a session with the item; with only the chat
   * on screen it goes there; otherwise its press lists "New session" and the chats in progress.
   */
  AttachToChatButton: ComponentType<AttachToChatButtonProps>
  /** Whether a chat is on screen: where `attachToChat` goes. */
  useChatOnScreen(): boolean
  /**
   * SDK 1.3: what the page can do now, declared again whenever what it shows changes (the innermost page's groups
   * first). Renshi lists them in ⌘K, runs their keys on the page and shows them on `?`; unmounted or hidden, they go.
   */
  useCommands(groups: PageCommandGroup[]): void
  /** The sessions already on an item. */
  useLinkedSessions(): (item: { key: string }) => LinkedSession[]
  /** The installation's views (none in a preview). */
  useAppViews(): AppViewInfo[]
  /** Opens Renshi's Add view dialog, filled in. */
  addAppView(view: ViewDraft): void
  /** `path`: the page it shows now, when the app's link to it changed (a path made of its name). */
  renameAppView(id: string, name: string, path?: string): Promise<void>
  removeAppView(id: string): Promise<void>
  /** The installation's page in Settings, where its key is changed: its Change key dialog open (SDK 1.4). */
  openAppSettings(): void
  /**
   * SDK 1.5, from a press in a session's tab (`"session": true`): Renshi's dialog where the user enters these variables'
   * values, for an environment of the project (its id), else the session's own. The page never sees a value.
   */
  openVariables(names: string[], environment?: string): void
  /** SDK 1.5, from a press in a session's tab (`"session": true`): the project's environments, in Settings. */
  openEnvironments(): void
  /** In the computer's browser. */
  openUrl(url: string): void
  /**
   * The address of one of the app's pictures, videos or sounds (SDK 1.5), for an `<img>` or a `<video>`. `path`: the
   * absolute one server.ts has (`dataDir`, a session's `filesDir`), or one relative to `dataDir`, the kind to store. Ask
   * for it while rendering and never keep it: it ends with the page. Other kinds of file are not served.
   */
  fileUrl(path: string): string
  /** One of the app's text files (SDK 1.5), up to 1 MB: a log. `path` as for `fileUrl`. */
  readFile(path: string): Promise<string>
  /**
   * Opens a file or folder of the session the page shows in, in its Files tab (SDK 1.5). `path`: absolute, or relative to
   * the session's folder. On the user's press only; rejects outside a session and for a path that is not in it.
   */
  showInFiles(path: string, options?: { line?: number }): Promise<void>
  /** Shows one of the app's files, or one of its session's, in the file manager (SDK 1.5). On the user's press only. */
  showInFolder(path: string): Promise<void>
  /**
   * Saves a file where the user picks, in Renshi's Save dialog (SDK 1.4): false when they cancel. Call it from a press,
   * with the file, or a promise of it when its bytes must be fetched first (taken within 2 minutes).
   */
  saveFile(file: AppFile | Promise<AppFile>): Promise<boolean>
  /** Saves files in a folder the user picks (SDK 1.4): false when they cancel. Call it from a press, as `saveFile`. */
  saveFiles(files: AppFile[] | Promise<AppFile[]>): Promise<boolean>
  /**
   * Opens a file in the computer's app for its kind (SDK 1.4): a document or a picture, never a program (it rejects
   * then: save it instead). Call it from a press, as `saveFile`.
   */
  openFile(file: AppFile | Promise<AppFile>): Promise<void>
  /** Whether the page shows inside Renshi's Notifications screen. */
  useEmbedded(): boolean
  /** The count on a sidebar view's logo (the sidebar's footer bar and its ⋯ menu); undefined hides it. */
  setCount(count: number | undefined): void
  /** The page's title: the name a view of this page starts with. */
  setTitle(title: string | undefined): void
  useProjects(): ProjectInfo[]
  /** SDK 1.5: the session whose tab shows the page, for an app with `"session": true`; undefined anywhere else (the sidebar). */
  useSession(): PageSession | undefined
  /** The project the app is being built in (its preview), else undefined. */
  readonly currentProject: string | undefined
  useSessions(): ViewSession[]
  readonly db: AppDatabase
  /** useQuery for the app's own data: `load` runs again whenever its database changes. */
  useData<T>(load: () => Promise<T>, deps?: unknown[]): QueryState<T>
  /** Rows of a query, read again whenever the database changes. */
  useSql<T = Record<string, unknown>>(sql: string, params?: SqlParams, deps?: unknown[]): QueryState<T[]>
  /** Like useState, kept in the app's database and shared by its pages: [value, set, loaded]. */
  useStored<T>(name: string, initial: T): [T, (value: T) => void, boolean]
  readonly server: AppServerCalls
  /**
   * SDK 1.5: the tools of the app's own servers (`renshi.mcp`), as the agents have them: `await mcp.tests.run_tests({ all:
   * true })` gives what `run` returns. Renshi checks the input first; a page's call never asks the user.
   */
  readonly mcp: AppMcp
  /**
   * SDK 1.5: one of the app's settings Renshi draws (`renshi.settings`), following its changes: undefined while nothing is
   * chosen (a switch: false). A field kept `"per": "project"` is the project's of the session the page shows in.
   */
  useSetting<T extends SettingValue = SettingValue>(id: string): T | undefined
  /**
   * SDK 1.6: the installation's accounts (manifest `accounts`: Mail's mailboxes), the first one first, followed as they
   * change; none in a preview without keys.
   */
  useAccounts(): AppAccountInfo[]
  /**
   * SDK 1.6, from the user's press: Renshi's dialog that adds an account (none named), changes one's keys, or removes it
   * (`remove`). Resolves to the account's id, null when the user cancels.
   */
  openAccountDialog(options?: AccountDialogOptions): Promise<string | null>
  /**
   * SDK 1.6: what the page shows now (one thing open, a selection, a search), for Ask agent and the chat's suggestion;
   * null for nothing. One per page: the last mounted wins; unmounted, it goes.
   */
  useScreenContext(context: ScreenContext | null): void
  /**
   * SDK 1.6, from the user's press: Renshi's Ask agent box over the page, with the item (else the screen context) and
   * the words. Resolves to the chat it was sent to, null when the user closed it.
   */
  askAgent(options?: AskAgentOptions): Promise<AskAgentResult | null>
  /**
   * SDK 1.6: in a page that shows in a chat as one of the app's own tools' (`ToolDef.page`), that call, followed as it
   * runs; undefined anywhere else.
   */
  useToolCall<Data = unknown>(): PageToolCall<Data> | undefined
  /** SDK 1.6: the chat an own tool's page shows in. */
  readonly chat: PageChat
  /** SDK 1.6: whether the agent of the chat the page shows in is at work (false outside a chat). */
  useChatWorking(): boolean
  /**
   * SDK 1.6, for an app with `renshi.write`, from the user's press or key: the user's agent (Claude Code or Copilot) writes
   * the text asked, nothing else. Rejects with a `WriteError`.
   */
  write(request: WriteRequest, options?: WriteOptions): Promise<WriteResult>
  /**
   * Renshi's own screens' calls (projects, sessions, git, settings…), untyped here.
   * @deprecated Use the members above; `api` is not part of SDK 2.
   */
  readonly api: object
}

/**
 * The data an app and Renshi hand each other. Renshi's own code reads these from here (shared/core/app-items.ts, the
 * notifications feature): the shapes installed apps were built against must not drift with Renshi's internals.
 */

/**
 * One of an app's items as it hands it to a chat (`draggable`, "Attach to chat", `startSession`) or a notification
 * carries it: the same shape for an issue, a comment or anything else. It becomes an attachment pill that goes out with
 * one message; the agent gets `text`, the content as the app had it at that moment.
 */
export interface AppItemData {
  title: string
  /** The app's own id of it, for `onSession` of its server.ts: one that never changes, as a key may. */
  id?: string
  /** The item's own id when it has one ("ACM-142"): shown in mono before the title, and a chat's name. */
  key?: string
  /** What it is: "Issue", "Comment". */
  kind?: string
  /** One line about it: "In Review · High · Mara Keller". */
  meta?: string
  /** What the agent gets: everything the app knows about it (for an issue: status, priority, assignee, description, comments, link). */
  text: string
  /** Its page on the web. */
  url?: string
  /** Its page in the app (a route of its router): a click on the pill opens it there. */
  path?: string
  /**
   * Files that go with it (SDK 1.5), as paths in `dataDir` or the app's folder of the session (`filesDir`), up to 10 of
   * 50 MB, 100 MB in all: copied as they are then, and the agent gets where the copies are.
   */
  files?: string[]
  /** Its picture (SDK 1.5: png, jpeg, gif, webp, up to 8 MB), shown on the pill: a path as in `files`. */
  image?: string
  /**
   * How many things went wrong in it (SDK 1.5: a batch's failed tests): above 0, its pill has a red dot. As it is when
   * handed over: the pill does not follow the app afterwards.
   */
  problems?: number
  /** An item that is a file (an email's attachment, SDK 1.4): it goes into the chat as the file itself, an upload. */
  file?: AppFile
}

/** A file a page hands Renshi (SDK 1.4): to save, to open, or as an item. */
export interface AppFile {
  name: string
  /** Its media type: `application/pdf`. */
  type?: string
  /** Its bytes, base64. */
  data: string
}

/** `AttachToChatButton`'s props (SDK 1.3). */
export interface AttachToChatButtonProps {
  /** What goes into the chat (or the new session). */
  item: AppItemData
  /** The button's size, as `Button`'s: `sm` by default. */
  size?: 'xs' | 'sm' | 'default'
  /** `ghost` (a toolbar, the default) or `outline` (beside other outlined buttons). */
  variant?: 'ghost' | 'outline'
  /** The paperclip alone (and the chevron when it lists chats), named by its tooltip: for a narrow toolbar. */
  iconOnly?: boolean
}

/** A Renshi session on an item (`useLinkedSessions`). */
export interface LinkedSession {
  id: string
  title: string
  /** running: an agent works; waiting: it waits on the user; error; idle. */
  status: 'running' | 'waiting' | 'error' | 'idle'
  unread: boolean
}

/** A session as a page sees it (`useSessions`). */
export interface ViewSession extends LinkedSession {
  project: string
  createdAt: number
}

/** A Renshi project (`useProjects`, `projects()` of `@renshi/server`). */
export interface ProjectInfo {
  /** Absolute path of the main checkout: the project's id. */
  path: string
  name: string
  git: boolean
  /** "owner/repo" when the origin remote is on GitHub. */
  github?: string
}

/** Where a view shows: a row of Renshi's sidebar, or a tab of sessions' workspaces. */
export type AppViewPlace = 'sidebar' | 'sessions'

/** A saved page of the installation shown in one place (`useAppViews`). */
export interface AppViewInfo {
  id: string
  name: string
  place: AppViewPlace
  /** `sessions` only: the project whose sessions show it; unset = every session. */
  project?: string
  /** The app's router path with its query: `/issues?tab=assigned`. */
  path: string
}

/** What `addAppView` fills Renshi's Add view dialog with. */
export interface ViewDraft {
  name: string
  path: string
  place?: AppViewPlace
}

export interface StartSessionOptions {
  /** The words after the item's pill. */
  prompt?: string
  /** The project's path; else the user picks. */
  project?: string
  /** Send the first message at once instead of leaving it in the composer. */
  send?: boolean
}

/** SDK 1.1: what makes a `useQuery` answer the installation's, kept while Renshi runs (an older Renshi ignores it). */
export interface QueryOptions {
  /**
   * Names the query. With the `deps` (JSON values) it says which answer is kept: every page of the installation (in the
   * sidebar, in a session) asking the same shows it at once, and the answer is asked again quietly. Reload asks again.
   */
  key?: string
  /** For how many ms a kept answer is shown without asking again (default 0: ask each time a page wants it). */
  fresh?: number
}

/** What a query gives a page: `useQuery`, `useData`, `useSql`. */
export interface QueryState<T> {
  data?: T
  error?: string
  loading: boolean
  reload: () => void
}

/** Positional (`?`) as an array, named (`:name`) as an object. */
export type SqlParams = unknown[] | Record<string, unknown>

export interface RunResult {
  changes: number
  lastInsertRowid: number
}

/** A session as `sessions()` of `@renshi/server` gives it. */
export interface ServerSession {
  id: string
  title: string
  project: string
  /** SDK 1.5: the folder it works in (its separate copy, or the project's), for an app with `"session": true` only. */
  folder?: string
}

/** An environment of the session's project: a name whose variables a command may run with. */
export interface SessionEnvironment {
  id: string
  name: string
  /** The one the session runs against. */
  session?: boolean
}

/** SDK 1.5: the session a page shows in (`useSession`), or a call comes from. */
export interface SessionInfo {
  id: string
  title: string
  /** Absolute path of the project. */
  project: string
  /** Its git branch, when it is in a repository. */
  branch?: string
  /** The project's environments; empty when it has none. */
  environments: SessionEnvironment[]
}

/** SDK 1.5: what `useSession()` gives a page: its session, followed as it changes. */
export interface PageSession extends SessionInfo {
  /**
   * Moves on when files of the session's folder changed (those git ignores do not count), as Renshi's Changes sees them
   * every few seconds while the session is on screen: put it in a query's deps to ask again. 0 outside a git repository.
   */
  changed: number
}

/** A notification as server.ts hands it over, and gets it back in `onNotification` and the actions. */
export interface SentNotification {
  /** The app's own id, the same for later news about the same thing (an issue's): one row, the latest shown. */
  id: string
  kind: string
  title: string
  text: string
  key?: string
  page?: string
  url?: string
  item?: AppItemData
  /** When it happened: a date, an ISO string or milliseconds. Now without. */
  at?: Date | string | number
  read?: boolean
  /** Anything the app wants back in its handlers. JSON. */
  data?: unknown
}

/** `notifications` of `@renshi/server`. */
export interface ServerNotifications {
  /** The current list: what is new arrives, what changed follows, what is gone leaves. */
  sync(list: SentNotification[]): void
  /** One on its own, for something that happens and has no list to be read from again. */
  send(one: SentNotification): void
}

/** What a key check of server.ts (`checkKey`, `checkKeys`) answers. */
export interface AppKeyCheck {
  ok: boolean
  /** The organization or site the key opens. */
  account?: string
  /** Whose key it is. */
  user?: string
  /** `checkKeys`: the field at fault. */
  key?: string
  /** Refused: what to say under the field instead of "‹service› did not accept this key." ("This Odoo plan has no API."). */
  line?: string
}

/**
 * What server.ts's optional `describeKeys(values)` answers about the key fields, once a `format: "site"` key holds an
 * address (until then the site keys alone show). It gets the plain values typed so far (the site as its origin), never
 * a secret (a `{{SECRET}}` fails), and its `fetch` reaches only the typed site's origin.
 */
export interface KeysDescription {
  /** The keys to show, by name, in manifest order; absent = all. Keys not shown are neither required nor saved, except one `fill` gives (SDK 1.4: a mail server found from the address). */
  show?: string[]
  /** Values for fields the user has not typed in (a database name). */
  fill?: Record<string, string>
  /** A plain field's choices: shown as a select when there are several. */
  choices?: Record<string, string[]>
  /** A quiet word after a field's label: `{ ODOO_LOGIN: 'Odoo 18 and earlier' }`. */
  hints?: Record<string, string>
  /** One quiet line under the fields: "Odoo 19". */
  line?: string
  /** SDK 1.3: numbered steps above the line, for a key that must be fetched from the service (at most 6). */
  steps?: string[]
  /** SDK 1.4: a field's label instead of the manifest's: `{ MAIL_PASSWORD: 'App password' }`. */
  labels?: Record<string, string>
  /** SDK 1.4: where to get a key instead of its manifest `link`, and the link's words: `{ MAIL_PASSWORD: { label: 'Get one', url: 'https://…' } }` (https only). */
  links?: Record<string, { label: string; url: string }>
  /** The address is wrong: said under that field ("No Odoo at this address."); Install stays disabled. */
  problem?: { key: string; line: string }
}

/**
 * SDK 1.2: `@renshi/ui`'s RichTextEditor, the editor of Renshi's Notes tab for an app's text (a ticket's description):
 * formatted as it reads, never as markup; Markdown shortcuts as you type, "/" for blocks, a toolbar over a selection.
 */
export interface RichTextEditorProps {
  /** The text it starts from. Read once: give the editor a new `key` to start it again from another text. */
  value: string
  /** What `value` is written in, and what `onChange` gives back: the app never converts. */
  format: 'html' | 'markdown'
  /** After each edit the user makes (never for `value` itself): the whole text, '' when it is empty. */
  onChange: (value: string) => void
  /** The editor lost the focus: a good moment to save at once. */
  onBlur?: () => void
  /** What it says while empty. */
  placeholder?: string
  autoFocus?: boolean
  /**
   * Where a picture of the text loads from, by its address as written (the text keeps that address): for pictures behind
   * the app's keys (`fetchDataUrl`). Those of `value` are asked before the editor shows.
   */
  imageSrc?: (src: string) => string | Promise<string>
  /** Attributes of a link kept as written (a mention's id, `data-…`); others are dropped. */
  linkAttributes?: string[]
  /** "@" opens a menu of the people `mentions.search` finds; picking one puts its mention where "@" was. Read once. */
  mentions?: RichTextMentions
  /** false: no handle beside the hovered block (dragging it, + adding one below), for a box too narrow for it. */
  blockHandle?: boolean
  /** The editor, once it shows: to put something where the caret is (a mention picked from a menu). */
  onReady?: (editor: RichTextEditorHandle) => void
  className?: string
}

/** Someone "@" can mention, as the app's search found them. */
export interface RichTextMention {
  /** The app's id for them, unique in the list. */
  id: string
  /** Their name, as the menu (and usually the mention) shows it. */
  label: string
  /** A quieter second line: an address. */
  detail?: string
}

/** What "@" does in a RichTextEditor: the app searches its people and writes the mention in its own markup. */
export interface RichTextMentions {
  /** Who matches what follows "@" ('' right after it), asked after a short pause. A rejection's message shows in the menu. */
  search: (query: string) => Promise<RichTextMention[]>
  /** The HTML that replaces "@query" once one is picked (also with `format: 'markdown'`). A rejection leaves the text as typed. */
  insert: (mention: RichTextMention) => string | Promise<string>
  /**
   * `format: 'html'`: the element a mention is (`a[data-vss-mention]`), in `value` and in what `insert` gives. The editor
   * shows it as a name the caret steps over and Backspace removes whole, and writes it back as it came.
   */
  selector?: string
}

/** What an app may do to its RichTextEditor besides the user's typing. */
export interface RichTextEditorHandle {
  /** HTML (whatever the editor's format) put where the caret is, the editor focused. */
  insert(html: string): void
  focus(): void
}

/** SDK 1.5: what one of the app's settings Renshi draws holds: a switch's, or a text's or choice's. */
export type SettingValue = string | boolean

/** SDK 1.5: one choice of a setting, as server.ts's `settingChoices` gives it. */
export interface SettingChoice {
  value: string
  /** What it is called; its value without. */
  label?: string
  /** A quiet word after it: "14 tests". */
  hint?: string
}

/**
 * SDK 1.3: one thing the page can do now, for `useCommands`: Renshi lists it in ⌘K, runs its keys on the page, shows it on
 * the `?` sheet and in Settings → Shortcuts.
 */
export interface PageCommand {
  /** Stable for the same action, across groups and screens ("archive"): Renshi remembers the user's recent picks by it. */
  id: string
  /** What it does, starting with the verb: "Archive", "Go to Inbox", "Mark as unread". */
  label: string
  /** A lucide icon's name, in kebab case: "archive", "reply-all". */
  icon?: string
  /**
   * Its key on the page, or several ("enter" or "o"): one key with shift or not ("e", "shift+u", "#", "?", "enter",
   * "esc", "up", "/"), or two in a row ("g i"). Never mod, ctrl or alt: those are Renshi's, and such a key is dropped.
   */
  keys?: string | string[]
  /** Runs it: from ⌘K, or its key. */
  run(): void | Promise<void>
}

/** A titled group of commands: "This conversation", "Mail". */
export interface PageCommandGroup {
  title: string
  commands: PageCommand[]
}

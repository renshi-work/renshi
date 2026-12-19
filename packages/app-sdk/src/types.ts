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
  /**
   * SDK 1.6: the item is a set of the app's things, a selection or a search, as it was when handed over: the agent gets
   * the first rows, and reads the rest with the app's own tools (`rest`).
   */
  set?: AppItemSet
}

/** SDK 1.6: one row of a set (`AppItemSet.rows`). */
export interface AppItemSetRow {
  /** The app's id of it. */
  id: string
  title: string
  /** One line about it: "Mara Keller · 14:02". */
  line?: string
}

/** SDK 1.6: a selection or a search, as an item carries it (`AppItemData.set`). */
export interface AppItemSet {
  of: 'selection' | 'search'
  /** How many things it holds: all of them, not only `rows`. */
  count: number
  /** What one of them is called: "conversation". */
  noun?: string
  /** A search's words, as the user typed them. */
  query?: string
  /** Where it was looked in: "Inbox", "All mailboxes". */
  scope?: string
  /** When it was taken: ms since the epoch. */
  at: number
  /** The first ones, in the order shown (at most 50). */
  rows: AppItemSetRow[]
  /** Every one's id, when the app knows them (at most 10,000). */
  ids?: string[]
  /** The call of one of the app's own tools that lists the rest: its server, its tool and the input. */
  rest?: { server: string; tool: string; input: unknown }
}

/**
 * SDK 1.6: what a page shows now, for Ask agent and the chat's suggestion (`useScreenContext`): one thing open, a
 * selection or a search. `item` is asked only when the user takes it.
 */
export interface ScreenContext {
  kind: 'item' | 'selection' | 'search'
  /** What it is, in a few words: "Re: Q3 invoice", "12 selected", "Search in Inbox". */
  label: string
  /** How many things (a selection, a search). */
  count?: number
  /** A search's words. */
  query?: string
  /** Where: "Inbox", "All mailboxes". */
  scope?: string
  /** The app's ids of what it holds, the first 50 at most. */
  ids?: string[]
  /** The item a chat gets of it, made when the user takes it. */
  item: () => AppItemData | Promise<AppItemData>
}

/** SDK 1.6: what `askAgent` opens Renshi's Ask agent box with. */
export interface AskAgentOptions {
  /** What goes with the words: the screen context's item when absent. */
  item?: AppItemData
  /** The words the box starts with. */
  prompt?: string
}

/** SDK 1.6: where an Ask agent went: the chat it was sent to. */
export interface AskAgentResult {
  session: string
  chat: string
}

/**
 * SDK 1.6: one account of an installation (a mailbox in Mail: a set of the keys the manifest's `accounts` names), as its
 * pages and server.ts see it: never a secret.
 */
export interface AppAccountInfo {
  /** `1` for the installation's first set of keys, else 8 random characters. Never compare to `1` yourself. */
  id: string
  /** The value of the manifest's `accounts.label` key: "mara@example.com". */
  label?: string
  /** Its plain keys' values, by name. */
  values: Record<string, string>
  /** What its last check said: its keys accepted, refused, not all entered, or not checked yet. */
  state: 'connected' | 'refused' | 'missing' | 'unchecked'
  /** Refused: the check's own words. */
  line?: string
  createdAt: number
}

/** SDK 1.6: what `openAccountDialog` opens: a new account without `account`, else that one's keys, or its removal. */
export interface AccountDialogOptions {
  account?: string
  remove?: boolean
}

/** SDK 1.6: the call of one of the app's own tools whose page shows in a chat (`useToolCall`). */
export interface PageToolCall<Data = unknown> {
  /** The tool's name. */
  tool: string
  /** Its input, as the agent gave it (checked). */
  input: unknown
  /** What its `run` gave: undefined until it ended. */
  data?: Data
  /** Running, ended, or failed (its error said by Renshi's row). */
  status: 'running' | 'done' | 'failed'
}

/** SDK 1.6: the chat an own tool's page shows in (`chat` of `@renshi/app`); outside one, `send` rejects and `setContext` does nothing. */
export interface PageChat {
  /** The user's message in that chat, tagged "via ‹app›": sent after the user's press in the page, else left as a draft. At most 4,000 characters. */
  send(text: string): Promise<void>
  /** What the page tells the agent with the user's next message ("4 of 8 sent"): the latest replaces the one before. At most 2,000 characters. */
  setContext(text: string): void
}

/** SDK 1.6: a ready-made instruction of the writing help (`WriteRequest.preset`). */
export type WritePreset = 'shorter' | 'clearer' | 'friendlier' | 'fix' | 'translate'

/** SDK 1.6: what `write` asks the agent to write (`renshi.write` in the manifest). */
export interface WriteRequest {
  /** The user's words: "Shorter", "Say we can meet on Tuesday". At most 2,000 characters. */
  instruction: string
  /** The text it works on (the selection), as HTML; absent to write at the caret. At most 20,000 characters. */
  text?: string
  /** What it should know besides: the subject, the message answered. At most 40,000 characters in all. */
  context?: { label: string; text: string }[]
  format: 'html'
  /** The preset the instruction comes from, for Renshi's counts. */
  preset?: WritePreset
}

/** SDK 1.6: what `write` gives: the text written (HTML of p, br, strong, em, u, s, a, lists, blockquote) and who wrote it. */
export interface WriteResult {
  html: string
  /** The agent's name: "Claude Code". */
  agent: string
}

/** SDK 1.6: `write`'s options. */
export interface WriteOptions {
  signal?: AbortSignal
  /** The answer so far, as it comes. */
  onText?: (text: string) => void
}

/** SDK 1.6: why `write` failed, as its error's `code`. */
export type WriteErrorCode =
  | 'no-agent'
  | 'signed-out'
  | 'not-installed'
  | 'outdated'
  | 'timeout'
  | 'canceled'
  | 'failed'
  | 'empty'
  | 'not-allowed'
  | 'too-long'

/** SDK 1.6: `write`'s rejection. */
export interface WriteError extends Error {
  code: WriteErrorCode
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
  /**
   * SDK 1.7, refused: the service could not be reached (a mail server's `MAIL_UNREACHABLE`), not refused. A check Renshi
   * runs again by itself (at launch, for notifications) then keeps what it last said of keys that worked; a dialog still
   * refuses.
   */
  away?: boolean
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
   * the app's keys (`fetchDataUrl`). Those of `value` are asked before the editor shows; SDK 1.6: one that appears later
   * (a picture added, a text inserted) is asked then, a placeholder in its place meanwhile.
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
  /**
   * SDK 1.6: `mail` keeps what an email holds (no code, code block, table or to-do; text size and colour instead).
   * `signature`: an email signature, as mail's and the tables, inline styles, sized pictures and links a signature
   * pasted from Gmail, Outlook or a generator carries, each editable in place (a caret in a cell); `onFit` says when
   * `value` holds more than that. `notes` by default.
   */
  mode?: 'notes' | 'mail' | 'signature'
  /**
   * SDK 1.6, `mode="signature"`: once `value` is read, whether the editor holds it as it is (`false`: what it would
   * write back changes its layout, a grid for one). The editor still shows; the app shows the HTML instead and starts
   * the editor again (a new `key`) on another value. Its edits are the user's only, so it never writes `value` back by
   * itself.
   */
  onFit?: (fits: boolean) => void
  /**
   * SDK 1.6, `mode="mail"`: the message's signature, one block at the end of the text, chosen from the app's
   * (`RichTextSignatures`). Read once.
   */
  signatures?: RichTextSignatures
  /** SDK 1.6: the agent writes in the editor: Ask agent ✦ on a selection, and the caret's ⌘J. Read once. */
  ask?: RichTextAsk
  /**
   * SDK 1.6: the editor takes pictures, pasted, dropped or picked (RichTextToolbar's picture button), and gives each to
   * the app to keep; the text writes the address the app gives back, shown through `imageSrc`. Without it the editor
   * takes no picture file. Read once.
   */
  pictures?: RichTextPictures
  className?: string
}

/** SDK 1.6: how a RichTextEditor hands its pictures to the app (`RichTextEditorProps.pictures`). */
export interface RichTextPictures {
  /**
   * Keeps one picture (its bytes in base64) and resolves to the address the text writes for it (an email's
   * `cid:…`). Rejects in words for the user ("Pictures are limited to 25 MB in all."): the editor shows them and leaves
   * the picture out.
   */
  add: (picture: { name: string; type: string; data: string }) => Promise<{ src: string }>
  /** The MIME types it takes; others are refused before `add`. PNG, JPEG, GIF and WebP by default. */
  accept?: string[]
  /** The largest picture, in bytes; a larger one is refused before `add`. 10 MB by default. */
  maxBytes?: number
  /**
   * SDK 1.6: the pictures of the web a paste brings are fetched once by Renshi, on that paste (the user's act), checked
   * as a pasted file (`accept`, `maxBytes`) and handed to `add`, "Adding…" in their place meanwhile. One that could not
   * be fetched stays at its web address, shown as an empty frame, and `onWebPictures` hears it. Without it a mail or
   * signature editor leaves them out. Read once.
   */
  web?: boolean
  /** SDK 1.6, `web`: once a paste's web pictures (or `fetchWebPictures`') settled, those not added; `[]` when all were. */
  onWebPictures?: (failed: RichTextWebPicture[]) => void
  /**
   * SDK 1.6: pictures refused (their type or size, or `add`'s rejection), for the app to say where it wants (under the
   * field, with "Choose another file"). Without it they are toasts.
   */
  onRefused?: (refused: { name: string; reason: string }[]) => void
}

/** SDK 1.6: a picture of the web the editor could not add (`RichTextPictures.web`). */
export interface RichTextWebPicture {
  /** Its address, as the text still writes it. */
  src: string
  /** Its file's name from the address ("harbourline-logo.png"), else its host. */
  name: string
  /** Why, for the user: "harbourline.example did not answer.", "Only PNG, JPEG, GIF and WebP pictures." */
  error: string
}

/**
 * SDK 1.6: a mail editor's signature (`RichTextEditorProps.signatures`): one block at the end of the text, written
 * `<div data-renshi-signature="<id>" data-renshi-signature-name="<name>">…</div>` in `value` and in what `onChange`
 * gives, its inside exactly as `block` gave it. It shows as it will be sent (inert: no script or handler, its pictures
 * through `imageSrc`) and is never edited in place: selected, it shows its name as a small button whose menu lists
 * `choices()`, No signature and Edit signatures… (`edit`); RichTextToolbar's Signature button holds the same menu, to
 * put one back. Backspace or Delete on the selected block takes it out. Each change is one step of undo.
 */
export interface RichTextSignatures {
  /** The signatures offered now (the mailbox written from), in order; asked each time the menu opens. */
  choices: () => RichTextSignatureChoice[]
  /**
   * The block's inside for one of them, its pictures already where `imageSrc` finds them (an email's own `cid:`); null
   * when it is gone. Called on the user's pick, or by `RichTextEditorHandle.setSignature`.
   */
  block: (id: string) => Promise<string | null>
  /** Edit signatures…: the app opens where they are edited. Without it the menu has no such item. */
  edit?: () => void
}

/** SDK 1.6: one signature a mail editor offers (`RichTextSignatures.choices`). */
export interface RichTextSignatureChoice {
  id: string
  name: string
  /** The one a new message starts with: marked "Default" when there are several. */
  default?: boolean
}

/** SDK 1.6: how a RichTextEditor asks the agent to write (`RichTextEditorProps.ask`): usually through `write`. */
export interface RichTextAsk {
  /** The presets offered over a selection; all of them by default. */
  presets?: WritePreset[]
  /**
   * Asks for the text: `request` holds the user's instruction and the selection (none at the caret); the app adds its
   * context and calls `write`. The answer is shown as a change to accept or discard.
   */
  run(request: WriteRequest, options: { signal: AbortSignal; onText?: (text: string) => void }): Promise<{ html: string; agent?: string }>
}

/** SDK 1.6: a part of a RichTextEditor's text, as positions in its document. */
export interface RichTextRange {
  from: number
  to: number
}

/** SDK 1.6: the selected text (`RichTextEditorHandle.selection`). */
export interface RichTextSelection extends RichTextRange {
  /** The selection as HTML. */
  html: string
  /** As plain text. */
  text: string
}

/** SDK 1.6: what `RichTextEditorHandle.format` applies to the selection. */
export type RichTextFormat =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'link'
  | 'bulletList'
  | 'orderedList'
  | 'blockquote'
  | 'clear'
  | 'size'
  | 'color'

/** SDK 1.6: `@renshi/ui`'s RichTextToolbar: the formatting buttons of a mail editor, for its footer. */
export interface RichTextToolbarProps {
  /** The editor it formats (`onReady`'s); the buttons wait while there is none. */
  editor: RichTextEditorHandle | null | undefined
  /** The bar folds into the room it has, step by step (size and colour stay while they fit); below this width (px) every button but Signature folds behind "Aa" at once. 0 by default. */
  foldBelow?: number
  /** SDK 1.6: a picture button (a file picker), when the editor has `pictures`. Shown by default then. */
  picture?: boolean
  /** SDK 1.6: the Signature button at the row's end, when the editor has `signatures`. Shown by default then. */
  signature?: boolean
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
  /** SDK 1.6: what is selected now; null when nothing is (the caret alone). */
  selection(): RichTextSelection | null
  /**
   * SDK 1.6: shows `html` as a proposed change of `range` (or text at the caret), with Accept / Retry / Discard: resolves
   * to the user's answer. Accepted, it is one undo step.
   */
  propose(range: RichTextRange | 'caret', html: string): Promise<'accepted' | 'discarded' | 'retry'>
  /** SDK 1.6: opens Ask agent over the selection (or at the caret), its field filled with `instruction`. Needs `ask`. */
  openAsk(instruction?: string): void
  /** SDK 1.6: formats the selection: `size` takes a CSS size ("13px", '' for normal), `color` a colour ('' for the default). */
  format(mark: RichTextFormat, value?: string): void
  /**
   * SDK 1.6: resolves once no picture is being added ("Adding…" in the text: `pictures`), at once when none is. Those the
   * app kept are in the text then, `onChange` has given it; those refused were said. Send awaits it before it saves.
   */
  settled(): Promise<void>
  /**
   * SDK 1.6, `pictures.web`: fetches again the web pictures still in the text (a paste's that failed), each kept as a
   * pasted one. Call it on the user's press (Try again): resolves with those still not added.
   */
  fetchWebPictures(): Promise<RichTextWebPicture[]>
  /**
   * SDK 1.6, `pictures`: opens the file picker; the picture chosen replaces the one whose address is `replace` (as the
   * text writes it: a web picture not added), else goes at the caret. Call it on the user's press.
   */
  choosePicture(options?: { replace?: string }): void
  /**
   * SDK 1.6, `signatures`: the block becomes the signature `id` (asked of `block`), added at the text's end when there
   * is none; null takes it out. One step of undo; resolves once it shows. Another mailbox written from, for one.
   */
  setSignature(id: string | null): Promise<void>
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

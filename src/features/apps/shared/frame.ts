import { z } from 'zod'
import type { AppAccountInfo, PageSession } from '@renshi/app-sdk'
import type { InitialEntry } from 'react-router'
import type { Project } from '../../../shared/core/projects'
import { VARIABLE_NAME } from '../../../shared/variables'
import { commandKeys } from './commands'
import { APP_FILE_MAX_BYTES, APP_FILES_MAX, APP_FILES_MAX_BYTES } from './files'
import { EDITOR_KEYS, type EditorKey } from '../../../shared/core/editor-keys'
import type { SettingsWithVariables } from './settings-for-apps'
import type { AppSettingValue } from './setting-values'
import type { AppView, SessionAppItem } from './types'
import type { ItemHighlightStyle } from './item-highlight'

/**
 * What an app's page, running in its own frame (`renshi-app://<holder>.apps.renshi/`, docs/adr/0007), may ask of Renshi: one
 * closed table of operations over the frame's `MessagePort`. The parent (Renshi's window) parses every message with
 * `parseFrameOp` and binds it to the app that owns the frame: nothing a page sends names whose keys, database,
 * server.ts or items it acts on.
 *
 * A message is `{ op, id?, ...payload }` (`id` is the envelope's: no payload names it). An op that wants an answer
 * carries `id`; the parent replies with a `FrameReply` of the same id.
 */

const text = (max: number) => z.string().max(max)
const json = z.unknown()
const rect = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
const point = { x: z.number(), y: z.number() }

/** An item as the page hands it over (`AppItemData` of @renshi/app-sdk): never with a `source`, the parent adds its own. */
// The files' schemas live here, not in files.ts: the preload reads `./index`, and zod is not in its sandbox.
/** The base64 length of `bytes` bytes, padded. */
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** A file as a page sends it: a name, a media type, its bytes as base64 (checked again in main as they are decoded). */
export const appFileSchema = z.object({
  name: z.string().max(1_000),
  type: z.string().max(200).optional(),
  data: z
    .string()
    .max(base64Length(APP_FILE_MAX_BYTES), `is over ${APP_FILE_MAX_BYTES / 1024 / 1024} MB`)
    .refine((data) => BASE64.test(data) && data.length % 4 !== 1, 'is not base64')
})

/** `saveFiles`' files: one at least, under the count and the bytes in all. */
export const appFilesSchema = z
  .array(appFileSchema)
  .min(1)
  .max(APP_FILES_MAX)
  .refine((files) => files.reduce((sum, f) => sum + f.data.length, 0) <= base64Length(APP_FILES_MAX_BYTES), `are over ${APP_FILES_MAX_BYTES / 1024 / 1024} MB in all`)

/** SDK 1.6's limits: a set's rows and ids, a screen context's ids, what a page tells a chat, what `write` takes. */
export const SET_ROWS_MAX = 50
export const SET_IDS_MAX = 10_000
export const SCREEN_IDS_MAX = 50
export const CHAT_MESSAGE_MAX = 4_000
export const MODEL_CONTEXT_MAX = 2_000
export const WRITE_INSTRUCTION_MAX = 2_000
export const WRITE_TEXT_MAX = 20_000
export const WRITE_CONTEXT_MAX = 40_000

/** An op refused because it needs the user's press (`FrameReply.code`, the frame's Error `code`). */
export const NEEDS_PRESS = 'needs-press'

/** The most pictures one paste, drop or pick may keep on one `picturePress`. */
export const PICTURE_GRANT_USES = 20

/**
 * SDK 1.6 (`RichTextPictures.web`): one picture of the web a paste brought, as main fetched it on the user's act
 * (`webPictures`): its bytes in base64, or why not, in words for the user.
 */
export type WebPictureResult = { url: string; ok: true; name: string; type: string; data: string } | { url: string; ok: false; error: string }

/** An item's set (SDK 1.6, `AppItemSet`): a selection or a search, its first rows, its ids, the tool that lists the rest. */
const itemSet = z.object({
  of: z.enum(['selection', 'search']),
  count: z.number().int().min(0),
  noun: text(100).optional(),
  query: text(2_000).optional(),
  scope: text(200).optional(),
  at: z.number(),
  rows: z.array(z.object({ id: text(500), title: text(2_000), line: text(2_000).optional() })).max(SET_ROWS_MAX),
  ids: z.array(text(500)).max(SET_IDS_MAX).optional(),
  rest: z.object({ server: text(20), tool: text(200), input: json }).optional()
})

const item = z.object({
  title: text(2_000),
  id: text(500).optional(),
  key: text(200).optional(),
  kind: text(200).optional(),
  meta: text(2_000).optional(),
  text: text(1_000_000),
  url: text(8_000).optional(),
  path: text(8_000).optional(),
  /** Files of the app (main checks where they are, how many and how big: `main/files/item-files.ts`). */
  files: z.array(text(8_000)).max(100).optional(),
  image: text(8_000).optional(),
  problems: z.number().int().min(0).max(1_000_000).optional(),
  /** An item that is a file (SDK 1.4): it goes into the chat as an upload of the session, never with a path. */
  file: appFileSchema.optional(),
  /** SDK 1.6: a selection or a search. */
  set: itemSet.optional()
})

/** What a page shows now (`useScreenContext`, SDK 1.6), without its `item`, which the frame makes when asked (`screenItem`). */
const screenContext = z.object({
  kind: z.enum(['item', 'selection', 'search']),
  label: text(200),
  count: z.number().int().min(0).optional(),
  query: text(2_000).optional(),
  scope: text(200).optional(),
  ids: z.array(text(500)).max(SCREEN_IDS_MAX).optional()
})

/** `write`'s request (SDK 1.6, `WriteRequest`), under its limits. */
export const writeRequestSchema = z.object({
  instruction: z.string().trim().min(1).max(WRITE_INSTRUCTION_MAX),
  text: text(WRITE_TEXT_MAX).optional(),
  context: z
    .array(z.object({ label: text(200), text: text(WRITE_CONTEXT_MAX) }))
    .max(20)
    .refine((parts) => parts.reduce((sum, p) => sum + p.label.length + p.text.length, 0) <= WRITE_CONTEXT_MAX, `is over ${WRITE_CONTEXT_MAX} characters in all`)
    .optional(),
  format: z.literal('html'),
  preset: z.enum(['shorter', 'clearer', 'friendlier', 'fix', 'translate']).optional()
})


const request = z.object({
  url: text(64_000),
  method: text(20).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional()
})

const sqlRequest = z.object({
  op: z.enum(['query', 'run', 'exec']),
  sql: z.string(),
  params: z.union([z.array(json), z.record(z.string(), json)]).optional()
})

const report = z.object({
  at: z.number(),
  settled: z.boolean(),
  errors: z.array(z.string()).max(30),
  requests: z
    .array(z.object({ method: z.string(), url: z.string(), status: z.number().optional(), error: z.string().optional(), ms: z.number().optional() }))
    .max(60),
  /** The page box, in the frame's coordinates: the parent turns it into the window's. */
  rect: rect.optional()
})

const viewPlace = z.enum(['sidebar', 'sessions'])
const keyEvent = {
  key: text(64),
  code: text(64),
  altKey: z.boolean(),
  ctrlKey: z.boolean(),
  metaKey: z.boolean(),
  shiftKey: z.boolean(),
  repeat: z.boolean(),
  /** Pressed in a text field of the page: Renshi's handlers leave it alone, as they do a key typed in one of Renshi's. */
  field: z.boolean().optional()
}

/**
 * A page's commands (`useCommands`, SDK 1.3), without their `run`s: the keys checked here, a key with mod, ctrl or alt
 * dropped (`commandKeys`).
 */
const commandGroups = z
  .array(
    z.object({
      title: text(200),
      commands: z
        .array(
          z.object({
            id: text(200),
            label: text(200),
            icon: text(100).optional(),
            keys: z
              .array(text(40))
              .max(8)
              .transform((keys) => commandKeys(keys))
              .optional()
          })
        )
        .max(200)
    })
  )
  .max(20)

/** The mouse's side buttons (`MouseEvent.button` 3 and 4): Back (-1) and Forward (1), else null. */
export function historyStep(button: number): -1 | 1 | null {
  return button === 3 ? -1 : button === 4 ? 1 : null
}

/** What a drag carries that Renshi's fields and editors, and pages, read: a selection's text and HTML, a link's address. */
const dragData = z.object({ text: text(1_000_000).optional(), html: text(2_000_000).optional(), uri: text(64_000).optional() })
const dropEffect = z.enum(['none', 'copy', 'move', 'link'])
const effectAllowed = z.enum(['none', 'copy', 'copyLink', 'copyMove', 'link', 'linkMove', 'move', 'all', 'uninitialized'])

/** The drag data the relay carries, by its type on a `DataTransfer`. */
export const DRAG_DATA_TYPES = { text: 'text/plain', html: 'text/html', uri: 'text/uri-list' } as const
export type DragData = z.infer<typeof dragData>
export type DropEffect = z.infer<typeof dropEffect>
export type EffectAllowed = z.infer<typeof effectAllowed>

/** Each op and its payload. Asking ops (`id` required) are in `ASKING_OPS`. */
export const FRAME_OPS = {
  // ---- @renshi/app, through main with the frame's own app
  fetch: z.object({ request }),
  fetchDataUrl: z.object({ url: text(64_000), headers: z.record(z.string(), z.string()).optional() }),
  sql: z.object({ request: sqlRequest }),
  /** `grant`: a `picturePress` the call uses (in a chat, for a press that has lapsed). */
  call: z.object({ name: text(200), args: z.array(json), grant: text(64).optional() }),
  /** A tool of one of the app's own servers (`mcp.<server>.<tool>(input)`): the app's servers only, never a vendor's. */
  tool: z.object({ server: text(20), name: text(200), input: json, grant: text(64).optional() }),
  /** One of `@renshi/app`'s deprecated `api` reads (legacy-api.ts decides which answer). */
  legacyApi: z.object({ name: text(100), args: z.array(json) }),
  /** The page listens to `api.onEvent` (`on`), or no longer does: Renshi sends its events (`legacyEvent`) meanwhile. */
  legacyEvents: z.object({ on: z.boolean() }),
  report: z.object({ report }),
  startSession: z.object({
    item: item.nullable(),
    options: z.object({ prompt: text(100_000).optional(), project: text(4_000).optional(), send: z.boolean().optional() })
  }),
  /** One of the app's own skills, called in the message box of the chat on screen (only on the user's press). */
  composeSkill: z.object({ skill: text(64), text: text(100_000).optional() }),
  /** `chat`: that chat of it, activated (the Open of `AttachToChatButton`'s toast). */
  openSession: z.object({ session: text(200), chat: text(200).optional() }),
  /**
   * An item into a chat: the one named, else the one on screen; `'new'`, or no chat named and none on screen, starts a
   * session with it (`startSession`'s way). Answers `FrameAttached` when it went into a chat.
   */
  attach: z.object({ item, chat: z.union([z.literal('new'), text(200)]).optional() }),
  addView: z.object({ view: z.object({ name: text(200), path: text(8_000), place: viewPlace.optional() }) }),
  renameView: z.object({ view: text(200), name: text(200), path: text(8_000).optional() }),
  removeView: z.object({ view: text(200) }),
  openAppSettings: z.object({}),
  /** Renshi's dialog to enter these variables' values, in an environment of the session's project (the session's own without). */
  openVariables: z.object({ names: z.array(text(200).regex(VARIABLE_NAME)).min(1).max(50), environment: text(200).optional() }),
  /** The session's project's environments, in Settings. */
  openEnvironments: z.object({}),
  openUrl: z.object({ url: text(64_000) }),
  // ---- the app's files, and its session's (main checks every path: main/files/app-files.ts)
  readFile: z.object({ path: text(8_000) }),
  /** The session's Files tab; on the user's press only, as `showInFolder`. */
  showInFiles: z.object({ path: text(8_000), line: z.number().int().positive().optional() }),
  showInFolder: z.object({ path: text(8_000) }),
  /**
   * SDK 1.4's files, each on the user's press in the frame: saved where they pick (Renshi's Save dialog; a folder for
   * several, no file written over), or opened in the computer's app for its kind (documents and pictures only).
   */
  /** The user's press taken now, for a file whose bytes come later: a grant the next file op names (`filePress`). */
  filePress: z.object({}),
  saveFile: z.object({ file: appFileSchema, grant: text(64).optional() }),
  /**
   * SDK 1.6: the user's paste, drop or pick of `count` pictures in a RichTextEditor (`frame/kit/rich-text-pictures.ts`),
   * taken while their act is fresh: in a chat, a grant `count` calls or tools that keep them name; null elsewhere (none
   * needed). Refused (`NEEDS_PRESS`) in a chat without the user's act.
   */
  picturePress: z.object({ count: z.number().int().min(1).max(PICTURE_GRANT_USES) }),
  /**
   * SDK 1.6: the pictures of the web a paste brought into a RichTextEditor with `pictures.web` (or its
   * `fetchWebPictures`), fetched by main on the user's act only, asked at once (http(s), no address of this computer or
   * its network, PNG, JPEG, GIF or WebP up to 10 MB, 15 s each). Answers `WebPictureResult[]`, in order.
   */
  webPictures: z.object({ urls: z.array(text(8_000)).min(1).max(PICTURE_GRANT_USES) }),
  saveFiles: z.object({ files: appFilesSchema, grant: text(64).optional() }),
  openFile: z.object({ file: appFileSchema, grant: text(64).optional() }),
  setCount: z.object({ count: z.number().optional() }),
  setTitle: z.object({ title: text(500).optional() }),
  /** The page's commands now (none: `[]`); Renshi runs one with `command`. */
  commands: z.object({ groups: commandGroups }),
  /** `?` was pressed on a page that declared commands: Renshi shows them on its sheet. */
  shortcuts: z.object({}),
  // ---- state shared with the app's other pages
  /** A `useStored` write, for the app's other running pages. */
  stored: z.object({ name: text(500), value: json }),
  /** A `useViewState` write, kept in Renshi's storage. */
  viewState: z.object({ name: text(500), value: json }),
  /**
   * SDK 1.1's query cache: a key's lease (one question at a time across the app's pages, `force` for a reload()), then
   * its answer for the others: `data` only when it survives a structured clone unchanged (`shared`), else only that
   * the lease is free.
   */
  query: z.discriminatedUnion('step', [
    z.object({ step: z.literal('lease'), key: text(10_000), force: z.boolean().optional() }),
    z.object({
      step: z.literal('answer'),
      key: text(10_000),
      lease: z.number().int().nonnegative(),
      shared: z.boolean(),
      data: json.optional(),
      error: z.string().optional()
    })
  ]),
  // ---- what the kit's own components ask (a web link in MarkdownContent)
  /** The icon of a link's site, as Renshi shows one for a link the agent wrote. */
  favicon: z.object({ url: text(8_000) }),
  /** The installed web browsers, for a link's "Open in ▸". */
  browsers: z.object({}),
  defaultBrowser: z.object({}),
  openIn: z.object({ url: text(64_000), app: text(500) }),
  /**
   * A `renshi://settings/…` or `renshi://preview/…` link the page shows (`watch`) or no longer does: Renshi sends how its chip
   * looks (`FrameDown` `link`), or nothing outside a session, where it stays text.
   */
  link: z.object({ href: text(8_000), watch: z.boolean() }),
  /** Its chip was pressed: Renshi opens what it names (a variable's value field at `rect`, in the frame's coordinates). */
  openLink: z.object({ href: text(8_000), rect }),
  // ---- the frame on screen
  /** Its overlays (dialogs, menus, popovers, toasts) in the frame's coordinates, or none open. `popup`: one is not a toast. */
  overlay: z.object({ overlay: z.object({ rects: z.array(rect).max(50), modal: z.boolean(), popup: z.boolean() }).nullable() }),
  /** The page's content height, when it shows inside a Renshi scroller. */
  height: z.object({ height: z.number().nonnegative() }),
  /** A programmatic focus(): granted only while Renshi's own focus is free. */
  focus: z.object({}),
  /** A key the page left unprevented, for Renshi's window handlers. */
  key: z.object(keyEvent),
  /** Edit › Undo / Redo (`FrameDown` `history`) the page left unprevented: Renshi's own, on the frame's focused field. */
  history: z.object({ action: z.enum(['undo', 'redo']) }),
  /** Pointer or keyboard, for Renshi's focus rings. */
  modality: z.object({ pointer: z.boolean() }),
  /** The page's first render (or why it does not run) is on screen: Renshi shows its row and drops its placeholder. */
  rendered: z.object({}),
  /** The page says its item does not exist or is out of reach (it threw a 404 `Response`), or no longer does. */
  missing: z.object({ missing: z.boolean() }),
  /** The mouse's Back (-1) or Forward (1) over the page: Renshi moves it as its row's Back / Forward do. */
  step: z.object({ step: z.union([z.literal(-1), z.literal(1)]) }),
  /** The page's router moved. */
  location: z.object({ key: text(200), type: z.enum(['PUSH', 'REPLACE', 'POP']), path: text(8_000), title: text(500).optional() }),
  /** An embedded page links elsewhere in the app: Renshi opens it full window. */
  leave: z.object({ path: text(8_000) }),
  // ---- drags (the relay, ADR 0007): Chromium delivers none between the frame and Renshi's document
  /**
   * A drag starts in the page: its item (`draggable` of @renshi/app; Renshi adds the app), what it carries that Renshi's fields
   * and editors read, and the effects it allows. Renshi lifts the frame over the window until `dragEnd`.
   */
  dragStart: z.object({ item: item.optional(), data: dragData, allowed: effectAllowed }),
  /** The drag is over Renshi (outside the page) at this point: Renshi answers with `dragAnswer`. */
  dragOver: z.object(point),
  /** Back over the page. */
  dragLeave: z.object({}),
  drop: z.object(point),
  dragEnd: z.object({}),
  /** A drag from Renshi (`dragIn`) over the page: what its element at the point allows ('none': it refuses it). */
  dragInEffect: z.object({ effect: dropEffect }),
  // ---- SDK 1.6 (docs/architecture/mail-next-plan.md)
  /**
   * A: Renshi's account dialog, only on the user's press: a new account (none named), one's keys, or its removal.
   * Answers the account's id, null when cancelled.
   */
  openAccount: z.object({ account: text(64).optional(), remove: z.boolean().optional() }),
  /** B: what the page shows now (`useScreenContext`), or nothing. */
  screen: z.object({ context: screenContext.nullable() }),
  /** B: the screen context's item, made for Renshi's `screenItem` request (null when the page has none any more). */
  screenItem: z.object({ request: z.number().int().nonnegative(), item: item.nullable(), error: text(2_000).optional() }),
  /** B: Renshi's Ask agent box, only on the user's press. Answers `FrameAsked`, null when the user closed it. */
  ask: z.object({ item: item.optional(), prompt: text(100_000).optional() }),
  /** C: the own tool's call the page shows in a chat (`FrameToolCall`), null outside one; then `toolCall` down as it changes. */
  toolCall: z.object({}),
  /** C: the user's message in the chat the page shows in (`chat.send`): sent after a press in the frame, else a draft. */
  chatMessage: z.object({ text: z.string().trim().min(1).max(CHAT_MESSAGE_MAX) }),
  /** C: what the page tells the agent with the next message (`chat.setContext`), the latest replacing the one before. */
  modelContext: z.object({ text: text(MODEL_CONTEXT_MAX) }),
  /**
   * D: the writing help (`write`), only with the manifest's `write` and on the user's press or key. Answers `WriteResult`;
   * `stream`: the answer so far comes down as `writeText` with this op's id.
   */
  write: z.object({ request: writeRequestSchema, stream: z.boolean() }),
  /** D: the `write` whose op had this id is no longer wanted. */
  writeCancel: z.object({ write: z.number().int().nonnegative() }),
  /** D: what the user did with what `write` gave (for Renshi's counts, never the text). */
  writeOutcome: z.object({ write: z.number().int().nonnegative(), outcome: z.enum(['accepted', 'discarded', 'retried']) }),
  /** D: the menu keys the page claims while it has the focus (none: `[]`); Renshi sends them down as `editorKey`. */
  editorKeys: z.object({ keys: z.array(z.enum(EDITOR_KEYS)).max(EDITOR_KEYS.length) })
} as const

export type FrameOpName = keyof typeof FRAME_OPS
export type FrameOps = { [K in FrameOpName]: z.infer<(typeof FRAME_OPS)[K]> }
/** One message of the page: an op, its payload, and the id its answer comes back with. */
export type FrameOp = { [K in FrameOpName]: { op: K; id?: number } & FrameOps[K] }[FrameOpName]

/** The ops that answer: the frame awaits a `FrameReply` with the same id. */
export const ASKING_OPS: ReadonlySet<FrameOpName> = new Set([
  'fetch',
  'fetchDataUrl',
  'sql',
  'call',
  'tool',
  'legacyApi',
  'startSession',
  'readFile',
  'showInFiles',
  'showInFolder',
  'composeSkill',
  'attach',
  'filePress',
  'picturePress',
  'webPictures',
  'saveFile',
  'saveFiles',
  'openFile',
  'renameView',
  'removeView',
  'focus',
  'query',
  'favicon',
  'browsers',
  'defaultBrowser',
  'openAccount',
  'ask',
  'toolCall',
  'chatMessage',
  'write'
])

/** The parent's answer to an asking op. `code` `NEEDS_PRESS`: refused for want of the user's press (not the app's words). */
export type FrameReply = { id: number; ok: true; value?: unknown } | { id: number; ok: false; error: string; code?: typeof NEEDS_PRESS }

/** The parent's first message, on `window.postMessage` with the port: the only one the frame takes from outside it. */
export interface FrameConnect {
  type: 'renshi:connect'
}

export const FRAME_CONNECT: FrameConnect['type'] = 'renshi:connect'

/** A query's answer as the app's pages share it (query-cache.ts's `QueryState`). */
export interface SharedQueryState {
  data?: unknown
  error?: string
  loading: boolean
}

/** A session as a page reads it (`RenshiSession` of the runtime): its app items only the page's own app's. */
export interface FrameSession {
  id: string
  title: string
  project: string
  createdAt: number
  updatedAt: number
  appItems?: SessionAppItem[]
  status: 'idle' | 'running' | 'error'
  waiting: boolean
  unread: boolean
}

/** A chat in progress a page can attach an item to (`AttachToChatButton`, `AttachToChatMenuItem`). */
export interface FrameChat {
  id: string
  /** The session's title; "Session › Chat" when it has several open chats. */
  name: string
  session: string
  /** Its project's name ("No project" there). */
  project: string
  /** As its dot shows it: at work, waiting on the user, stopped with an error, done and not seen yet, at rest. */
  status: 'running' | 'waiting' | 'error' | 'done' | 'idle'
  /** The chat on screen, where an attach with no chat named goes. */
  onScreen: boolean
  /** The new session page's (its first message not sent): on screen, it is the menu's only "New session". */
  draft?: true
}

/** `attach`'s answer when the item went into a chat (null when a session started with it, or nothing happened). */
export interface FrameAttached {
  session: string
  chat: string
  /** The chat's name, as `FrameChat` has it. */
  name: string
  /** It is on screen (the session shows, the chat activated): nothing to open. */
  shown: boolean
}

/** `ask`'s answer (SDK 1.6, `AskAgentResult`): the chat the words went to. */
export interface FrameAsked {
  session: string
  chat: string
}

/** `toolCall`'s answer and the down `toolCall` (SDK 1.6, `PageToolCall`): the call a page in a chat shows. */
export interface FrameToolCall {
  tool: string
  input: unknown
  data?: unknown
  status: 'running' | 'done' | 'failed'
}

/** What Renshi shows a page and may change while it runs. */
export interface FrameState {
  sessions: FrameSession[]
  projects: Project[]
  /** The installation's views (none for a preview). */
  views: AppView[]
  /** The chats in progress, the one on screen first, then the latest sessions' (at most 12). */
  chats: FrameChat[]
  chatOnScreen: boolean
  /** The project of the session a preview is built in. */
  currentProject?: string
  /** The values of the settings Renshi draws (`settingsFor`), for the project of the session the page shows in. */
  settings: Record<string, AppSettingValue>
  /** The session whose tab shows the page, for an app with `"session": true`. */
  session?: PageSession
  theme: 'dark' | 'light'
  /** The page paints its theme's background: it is not Renshi's theme (check_app's picture), which would show through. */
  opaque?: boolean
  /** The text metrics the page's place inherits in Renshi (a pane's or Settings' smaller text), for the page box. */
  text?: FrameText
  /** An <Activity> hides the page (a sidebar view kept while another shows). */
  hidden: boolean
  /** SDK 1.6: the installation's accounts (`useAccounts`); none for a preview without keys. */
  accounts?: AppAccountInfo[]
  /** SDK 1.6: the agent of the chat the page shows in is at work (`useChatWorking`). */
  chatWorking?: boolean
  /** How the page marks what it can hand to the agent (`draggable(item)`): absent when Off and in check_app's picture. */
  highlight?: FrameHighlight
}

/** The item highlight as the page draws it: the colours are CSS values (a token's `var(…)` or an `oklch(…)`). */
export interface FrameHighlight {
  mode: 'hover' | 'always'
  style: ItemHighlightStyle
  fill: string
  line: string
}

/** The inherited text metrics a page's place has in Renshi, as computed there (colors follow the theme by themselves). */
export interface FrameText {
  fontSize: string
  lineHeight: string
  fontWeight: string
  letterSpacing: string
}

/** The page's code: main serves it as `app.js?build=<build>`. */
export interface FrameBuild {
  build: string
  /** The host modules loaded only for an app that imports them (recharts, date-fns). */
  uses: string[]
  /** Where the router starts: the view's history. */
  history: { initialEntries: InitialEntry[]; initialIndex: number }
}

/** The events `api.onEvent` of `@renshi/app` (SDK 1, frame/runtime/legacy-api.ts) still gives, in their 0.6.0 shapes. */
export type LegacyApiEvent =
  | { type: 'settings'; settings: SettingsWithVariables }
  | { type: 'projects'; projects: Project[] }
  | { type: 'meta'; meta: unknown }
  | { type: 'deleted'; sessionId: string }
  | { type: 'apps' }
  | { type: 'app-data'; key: string }

/** The parent's `start`, once, after `connect`: everything the page reads before its first render. */
export interface FrameStart extends FrameBuild {
  /** The app (`appKey`): the page's own items in sessions are those `from` it. */
  appKey: string
  state: FrameState
  /** Embedded in a Renshi screen at this path: no AppToolbar, a link elsewhere is a `leave`. */
  embedded: boolean
  /** Embedded: the page's own subtree (`/settings`), whose paths it follows in place; a link elsewhere is a `leave`. */
  within?: string
  /** The app's `useViewState` values. */
  viewState: Record<string, unknown>
  /** The answers of the app's keyed queries, with when each was asked (SDK 1.1). */
  queries: [key: string, state: SharedQueryState, at: number][]
  /** Where the page box goes first. */
  geometry: FrameGeometry
  /** Renshi's input modality at the start. */
  pointer: boolean
  /** The frame's own token in its files' addresses (`fileUrl`): main knows the app and the session by it. */
  files: string
  /** `api.homeDir` (SDK 1). */
  homeDir: string
}

/**
 * Where the page box (B) sits in the frame (docs/adr/0007, geometry G1): insets from the viewport's edges, so that B
 * lands on the place Renshi keeps for it. `bottom` null: as tall as its content (inside a Renshi scroller). `size`: the
 * viewport they are for (the frame applies them once its viewport has it). `clip`: lifted over the window, the part of B
 * Renshi shows (insets of B); the rest is hidden, as Renshi's own scroller hid it.
 */
export interface FrameGeometry {
  page: [top: number, right: number, bottom: number | null, left: number]
  size: [width: number, height: number]
  clip: [top: number, right: number, bottom: number, left: number] | null
}

/** A key Renshi sends a page (pressed in Renshi outside a text field), dispatched on the page's body. */
export interface FrameKey {
  key: string
  code: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  repeat: boolean
  /** A handler in Renshi took it already. */
  prevented: boolean
}

/** How a `renshi://` link's chip looks in a page, as Renshi works it out (null: plain text). */
export type FrameLinkState =
  | { kind: 'settings'; label?: string; variable?: { key: string; set: boolean } }
  | { kind: 'preview'; count?: number }

/** What the parent sends down the port: answers, then pushes. Trusted by the frame (only its parent holds the port). */
export type FrameDown =
  | ({ type: 'reply' } & FrameReply)
  /**
   * A spare frame, before Renshi shows it (renderer/host/spare-frames.ts): the build its page will run, to load ahead (the
   * app's code and CSS, the host modules it imports), so that `start` only renders.
   */
  | { type: 'prepare'; build: string; uses: string[] }
  | ({ type: 'start' } & FrameStart)
  | ({ type: 'build' } & FrameBuild)
  | { type: 'state'; state: Partial<FrameState> }
  /** Renshi's row: a path, or a step back (-1) / forward (1); `replace` for an embedded page following its place. */
  | { type: 'navigate'; to: string | number; replace?: boolean }
  /** Reload in Renshi's row, or check_app showing the preview again: the page remounts and asks again. */
  | { type: 'reload' }
  /** The agent changed the app's data: the page asks again where it stands, nothing remounts. */
  | { type: 'refresh' }
  /** Another page of the app wrote a `useStored` / `useViewState` value. */
  | { type: 'stored'; name: string; value: unknown }
  | { type: 'viewState'; name: string; value: unknown }
  /** Another page's answer to a keyed query; `stale`: a Reload elsewhere in the app. */
  | { type: 'query'; key: string; state: SharedQueryState; at: number }
  | { type: 'stale' }
  /** The app's database changed. */
  | { type: 'data' }
  /** An `api.onEvent` event, while the page listens (`legacyEvents`): settings come with their secret values blanked. */
  | { type: 'legacyEvent'; event: LegacyApiEvent }
  /** Where the page box goes (each pane resize, scroll, overlay). */
  | { type: 'geometry'; geometry: FrameGeometry }
  /** Renshi lifted the frame for its overlays: they may show. */
  | { type: 'overlayAck' }
  /** A press on Renshi outside the page's open popover or menu: it dismisses as a press outside it did in Renshi's frame. */
  | { type: 'outsidePress' }
  | ({ type: 'key' } & FrameKey)
  /** Runs one of the page's commands (⌘K): the `id` it declared. */
  /** Run the page's command `id`, of the group titled `group` (⌘K's row). */
  | { type: 'command'; id: string; group?: string }
  /**
   * Edit › Undo / Redo with the focus in the frame (the menu takes ⌘Z before the page sees it): the frame dispatches it as
   * the key on its focused element, and sends back `history` when nothing prevented it.
   */
  | { type: 'history'; action: 'undo' | 'redo' }
  /** Renshi's last input was a pointer (no focus rings) or the keyboard. */
  | { type: 'modality'; pointer: boolean }
  | { type: 'link'; href: string; state: FrameLinkState | null }
  /** The page's drag over Renshi: what Renshi's element at the point allows (the frame sets it as the drag's dropEffect). */
  | { type: 'dragAnswer'; effect: DropEffect }
  /**
   * A drag from Renshi (or from another app's page) over this page, which Renshi relays: its types while it moves (its data
   * is unread until the drop, as in a drag), its data at the drop. Points are in the frame's coordinates.
   */
  | { type: 'dragIn'; phase: 'over'; x: number; y: number; types: string[]; allowed: EffectAllowed }
  | { type: 'dragIn'; phase: 'leave' }
  | { type: 'dragIn'; phase: 'drop'; x: number; y: number; data: DragData; allowed: EffectAllowed }
  // ---- SDK 1.6
  /** B: make the screen context's item now: the frame answers with the `screenItem` op of the same `request`. */
  | { type: 'screenItem'; request: number }
  /** C: the call the page shows changed (its data came, it failed). */
  | { type: 'toolCall'; call: FrameToolCall }
  /** D: the answer so far of the `write` op with this id. */
  | { type: 'writeText'; write: number; text: string }
  /** D: a menu key the page claimed (`editorKeys`) was pressed. */
  | { type: 'editorKey'; key: EditorKey }

const envelope = z.object({ op: z.string(), id: z.number().int().nonnegative().optional() })

/**
 * A page's message as an op, or why it is refused: an unknown op, a payload that does not match, an asking op without
 * an id. Fields the op does not name are dropped, so a payload never carries anything the parent did not ask for.
 */
export function parseFrameOp(message: unknown): { ok: true; op: FrameOp } | { ok: false; error: string } {
  const head = envelope.safeParse(message)
  if (!head.success) return { ok: false, error: 'Not an op.' }
  const { op, id } = head.data
  if (!Object.hasOwn(FRAME_OPS, op)) return { ok: false, error: `Unknown op "${op.slice(0, 40)}".` }
  const name = op as FrameOpName
  if (ASKING_OPS.has(name) && id === undefined) return { ok: false, error: `"${name}" needs an id.` }
  const payload = FRAME_OPS[name].safeParse(message)
  if (!payload.success) return { ok: false, error: `"${name}": ${payload.error.issues.map((i) => `${i.path.join('.') || 'payload'} ${i.message}`).join('; ')}` }
  return { ok: true, op: { ...(payload.data as object), op: name, ...(id !== undefined && { id }) } as FrameOp }
}

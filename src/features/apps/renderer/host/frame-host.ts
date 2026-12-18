import { appKey, type AppObject, type AppSource, type WriteOutcome } from '../../shared'
import {
  ASKING_OPS,
  NEEDS_PRESS,
  parseFrameOp,
  type FrameToolCall,
  type DragData,
  type DropEffect,
  type EffectAllowed,
  type FrameBuild,
  type FrameAsked,
  type FrameDown,
  type FrameGeometry,
  type FrameOp,
  type FrameOps,
  type FrameState,
  type LegacyApiEvent,
  type SharedQueryState
} from '../../shared/frame'
import type { DeclaredGroup } from '../../shared/commands'
import { legacyApi } from '../../frame/runtime/legacy-api'
import type { ViewDraft } from '../../frame/runtime/page-link'
import { errorMessage } from '@/lib/errors'
import { knownFavicon, linksClient, loadFavicon, originOf } from '../../../links/renderer'
import { homeDir, settingsClient } from '@/lib/clients'
import { agentArtifactsClient, appsClient } from '../client'
import { appActions, appObject, legacyHost, viewStateKey } from '../runtime/app-runtime'
import { QueryShare } from './query-share'
import { ACTIVATION_MS } from './user-acts'
import { trackUi } from '@/lib/telemetry'
import { releaseEditorKeys, windowEditorKeys } from './editor-keys'
import type { EditorKey } from '../../../../shared/core/editor-keys'


/** How long a press taken for a file still on its way stays good: a large attachment may take a while. */
export const GRANT_MS = 2 * 60_000
/** The most `picturePress` grants a frame keeps: a pick the user cancelled leaves one, the oldest goes first. */
const PICTURE_GRANTS_KEPT = 8
/** How many times one press may fetch again what its `webPictures` could not (Try again right after). */
const WEB_RETRIES = 3

/** An op refused for want of the user's press: its reply says so (`NEEDS_PRESS`), so a kit's own words replace these. */
class PressNeeded extends Error {
  readonly code = NEEDS_PRESS
}
/** How long Renshi waits for a page to make its screen context's item. */
export const SCREEN_ITEM_MS = 15_000
/** ⌘J sent down to a page (`editorKey` `ask`) counts as the user's key for an `ask` that comes back this soon. */
export const ASK_KEY_MS = 2_000

/** What a page shows now (`useScreenContext`), as it declared it: without its item. */
export type FrameScreen = NonNullable<FrameOps['screen']['context']>

/** A page's Ask agent (`ask`): the item it gave (else what is on screen, made on demand) and its words. */
export interface FrameAsk {
  /** The item the page gave: already this frame's app's. */
  object: AppObject | null
  /** What is on screen, when no item was given: its pill shows this, `item` makes it. */
  screen: FrameScreen | null
  prompt?: string
  /** The screen context's item, made by the page now (null when it has none any more). */
  item(): Promise<AppObject | null>
}

/** The page box, in the frame's coordinates or the window's. */
type Rect = { x: number; y: number; width: number; height: number }

/** The page's drag as Renshi relays it (drag-relay.ts): its item already this frame's app's `AppObject`. */
export type FrameDrag =
  | { op: 'dragStart'; object?: AppObject; data: DragData; allowed: EffectAllowed }
  | { op: 'dragOver'; x: number; y: number }
  | { op: 'dragLeave' }
  | { op: 'drop'; x: number; y: number }
  | { op: 'dragEnd' }

/**
 * What the place showing a frame does with what its page says (`AppFrame`): Renshi's row and
 * history, the view's count and title, geometry, focus, keys and drags. Each is optional: an op nobody takes is dropped.
 */
export interface AppFrameHostUi {
  onLocation?(key: string, type: FrameOps['location']['type'], path: string): void
  /** The page's first render (or its failure) shows. */
  onRendered?(): void
  /** The page says its item does not exist or is out of reach, or no longer does. */
  onMissing?(missing: boolean): void
  /** An embedded page links elsewhere in the app: Renshi opens it full window. */
  onLeave?(path: string): void
  onCount?(count: number | undefined): void
  onTitle?(title: string | undefined): void
  onAddView?(view: ViewDraft): void
  /** The page box in the window, for check_app's report and screenshot. */
  windowRect?(rect: Rect): Rect | undefined
  /** A programmatic focus(): true when Renshi's focus is free and the iframe now has it. */
  grantFocus?(): boolean
  /** The user just pressed or typed in this frame, on screen (`user-acts.ts`): not the page on its own. */
  userActed?(): boolean
  /** The iframe is the window's `document.activeElement` (a menu key's claim: `editor-keys.ts`). */
  focused?(): boolean
  onOverlay?(overlay: FrameOps['overlay']['overlay']): void
  onHeight?(height: number): void
  onKey?(key: FrameOps['key']): void
  /** Edit › Undo / Redo the page left: the focused field's own. */
  onHistory?(action: FrameOps['history']['action']): void
  onModality?(pointer: boolean): void
  /** The mouse's Back / Forward over the page. */
  onStep?(step: -1 | 1): void
  /** The page's drag (out to Renshi): its item made this frame's app's, never one the page names. */
  onDrag?(drag: FrameDrag): void
  /** What the page's element allows under a drag Renshi relays into it. */
  onDragIn?(effect: DropEffect): void
  /** The page shows a `renshi://` link (`watch`), or no longer does: its chip's look goes back with `link`. */
  onLink?(href: string, watch: boolean): void
  /** Its chip was pressed (`rect` in the frame's coordinates). */
  onOpenLink?(href: string, rect: Rect): void
  /** The user pressed for these variables' values, in an environment (by id) of the session's project. */
  onOpenVariables?(names: string[], environment?: string): void
  /** The user pressed for the project's environments settings. */
  onOpenEnvironments?(): void
  /** The page's commands now (`useCommands`), without their runs: `command` runs one. */
  onCommands?(groups: DeclaredGroup[]): void
  /** `?` on a page with commands: Renshi's sheet of its keys. */
  onShortcuts?(): void
  /** SDK 1.6: what the page shows now (`useScreenContext`), or nothing. */
  onScreen?(context: FrameScreen | null): void
  /** SDK 1.6: Ask agent, on the user's press or ⌘J: Renshi's box; where the words went, null when closed. */
  onAsk?(ask: FrameAsk): Promise<FrameAsked | null>
  /** SDK 1.6: the page shows an own tool's call in a chat (none elsewhere), as it is now. */
  result?(): FrameResult | undefined
}

/**
 * SDK 1.6: what a frame that shows an own tool's call in a chat (`AppResult`) has of it: the call, the chat's agent at
 * work, and the chat's ends the page's `chat` reaches (`chat.send`, `chat.setContext`).
 */
export interface FrameResult {
  call: FrameToolCall
  working: boolean
  /** The user's message in the chat (main tags it as from the app). */
  send(text: string): Promise<void>
  /** The words, in the chat's message box: what a page sends without the user's press, or a preview's. */
  draft(text: string): void
  setContext(text: string): Promise<void>
  /** Whether one of the app's own tools writes (not `readOnly`): from a chat's frame only on the user's press. */
  writes(server: string, name: string): boolean
  onTitle?(title: string | undefined): void
  onHeight?(height: number): void
  /** Escape the page left: the keyboard goes back to Renshi's frame around it. */
  onEscape?(): void
}

/** A page in a chat sends the user's message at most this often. */
export const CHAT_MESSAGE_EVERY_MS = 3_000

/** The port's parent end (a `MessagePort`; a test's own). */
export interface ParentPort {
  postMessage(message: FrameDown): void
  onmessage: ((event: MessageEvent) => void) | null
  close(): void
}

/** The running frames of each app (by `appKey`): `useStored`, `useViewState` and keyed answers cross between them. */
const frames = new Map<string, Set<AppFrameHost>>()
const shares = new Map<string, QueryShare>()

/** The app's keyed answers for `build`: a new build starts empty. */
function shareFor(key: string, build: string): QueryShare {
  const found = shares.get(key)
  if (found?.build === build) return found
  const made = new QueryShare(build, (from, query, state, at) => {
    for (const host of frames.get(key) ?? []) if (host !== from) host.post({ type: 'query', key: query, state, at })
  })
  shares.set(key, made)
  return made
}

/**
 * The installation's data changed outside its pages: each asks again where it stands, with its scroll, its drafts and its
 * open menus. One an <Activity> hides asks when it shows again; one that opens later shows what was kept and asks too.
 */
export function refreshApp(installationId: string) {
  const key = appKey({ kind: 'installation', installationId })
  shares.get(key)?.stale()
  for (const host of frames.get(key) ?? []) host.post({ type: 'refresh' })
}

/** An agent's calls in a row (twenty tickets closed) refresh the pages at most this often. */
const REFRESH_MS = 300
const refreshing = new Set<string>()

// The agent changed data through an installation's connector.
appsClient.on('connectorUsed', ({ installationId, wrote }) => {
  if (!wrote || refreshing.has(installationId)) return
  refreshing.add(installationId)
  setTimeout(() => {
    refreshing.delete(installationId)
    refreshApp(installationId)
  }, REFRESH_MS)
})

/** The fetch methods that only read: a page in a chat sends the others on the user's press only. */
const READS = new Set(['GET', 'HEAD'])

/** The legacy `api` reads that cross the port (frame/runtime/frame-link.ts `legacy`): the rest is refused in the frame. */
const LEGACY_READS = new Set(['listProjects', 'listSessions', 'getSettings', 'gitStatus', 'defaultBase', 'checkedOutBranch', 'projectHasCommits', 'branches'])

/** The sites the user entered in Settings (each project environment's URL): an app's link to one shows its icon. */
async function userSites(): Promise<Set<string>> {
  const settings = await settingsClient.get()
  const urls = Object.values(settings.projects ?? {}).flatMap((project) => (project.environments ?? []).map((environment) => environment.url))
  return new Set(urls.flatMap((url) => (url ? [originOf(url)] : [])).filter((origin): origin is string => !!origin))
}

/**
 * The parent of an app's page in its own frame (docs/adr/0007): it answers the page's ops, each parsed against the
 * closed table (`parseFrameOp`) and run as THIS frame's app, `source`, which comes from Renshi and never from the page.
 * So a page cannot fetch with another installation's keys, read its database or hand over its items. It also pushes
 * Renshi's state to the page and relays the app's shared state between its frames.
 */
export class AppFrameHost {
  readonly key: string
  private calls: ReturnType<typeof appActions>
  private share: QueryShare | undefined
  private offs: (() => void)[] = []
  private legacy: Record<string, unknown> | undefined
  /** `api.onEvent`'s subscription, while the page listens. */
  private legacyEvents: (() => void) | undefined
  private closed = false
  /** What this frame's file addresses carry (`fileUrl`), known to main while it runs. */
  private files = crypto.randomUUID()
  /** The page as main knows it: its server.ts calls end with it. */
  private page = crypto.randomUUID()
  private called = false
  /** SDK 1.6: what the page last said it shows (`screen`). */
  private shown: FrameScreen | null = null
  /** The page's answers Renshi waits for (`screenItem`), by request. */
  private screenAsks = new Map<number, { resolve: (item: AppObject | null) => void; reject: (err: Error) => void }>()
  private screenAsked = 0
  /**
   * The menu key the page claimed, last sent down (`editorKey`), and when: the user's act for one op only, the first to
   * use it. ⌘J opens Ask agent (`ask`) or lets the editor's Ask bar write (`write`), never both from one press.
   */
  private keyGiven: { key: EditorKey; at: number } | null = null
  /** When the page in a chat last sent (or drafted) a message (`chat.send`). */
  private lastMessage = -Infinity
  /**
   * When a press was last used for a `write`, a `chat.send` and a `webPictures` fetch: one press is good for one of each,
   * as a menu key is (`useKey`). Renshi sees no press in a frame, only its 5 s activation: the next use needs it to have
   * lapsed since.
   */
  private pressUsed = { write: -Infinity, send: -Infinity, web: -Infinity }

  constructor(
    private source: AppSource,
    private port: ParentPort,
    private ui: AppFrameHostUi = {},
    /** The session whose workspace shows the page (a preview's: the one it is built in): its server.ts calls are made there. */
    private sessionId?: string
  ) {
    this.key = appKey(source)
    this.calls = appActions(source, sessionId, this.page)
    port.onmessage = (event) => void this.receive(event.data)
  }

  /** The page's first render: Renshi's state, the build, where its router starts. */
  start(init: { build: FrameBuild; state: FrameState; embedded: boolean; within?: string; geometry: FrameGeometry; pointer: boolean }) {
    const peers = frames.get(this.key) ?? new Set()
    frames.set(this.key, peers)
    peers.add(this)
    this.share = shareFor(this.key, init.build.build)
    this.offs.push(appsClient.on('data', (e) => e.key === this.key && this.post({ type: 'data' })))
    const { source } = this
    if (source.kind === 'artifact') {
      // check_app waits for a render, also when nothing changed since the last one.
      this.offs.push(
        agentArtifactsClient.on('show', (e) => {
          if (!e.path && e.sessionId === source.sessionId && e.artifactId === source.artifactId) this.reload()
        })
      )
    }
    // Main knows the frame before the page asks for its first file.
    appsClient.frameFiles(this.files, { source, ...(this.sessionId && { sessionId: this.sessionId }) })
    this.post({
      type: 'start',
      ...init.build,
      appKey: this.key,
      state: this.ownState(init.state),
      embedded: init.embedded,
      ...(init.within !== undefined && { within: init.within }),
      viewState: this.viewStates(),
      queries: this.share.snapshot(),
      geometry: init.geometry,
      pointer: init.pointer,
      files: this.files,
      homeDir: homeDir()
    })
  }

  /** Renshi's state changed (sessions, projects, views, chats, theme, hidden). */
  push(state: Partial<FrameState>) {
    this.post({ type: 'state', state: this.ownState(state) })
  }

  /** A new build of the app: the page loads it at `history`. */
  build(build: FrameBuild) {
    this.share = shareFor(this.key, build.build)
    this.post({ type: 'build', ...build })
  }

  /** Renshi's row: a path, or Back (-1) / Forward (1). */
  navigate(to: string | number, replace?: boolean) {
    this.post({ type: 'navigate', to, ...(replace && { replace }) })
  }

  /** Runs one of the page's commands (⌘K), by the id it declared, in its group. */
  command(id: string, group?: string) {
    this.post({ type: 'command', id, ...(group !== undefined && { group }) })
  }

  /** Reload in Renshi's row: the page remounts and every page of the app asks its keyed queries again. */
  reload() {
    this.share?.stale()
    for (const host of frames.get(this.key) ?? []) if (host !== this) host.post({ type: 'stale' })
    this.post({ type: 'reload' })
  }

  /** What the page shows now (`useScreenContext`), as it last said: null for nothing. */
  get screen(): FrameScreen | null {
    return this.shown
  }

  /**
   * The screen context's item, made by the page now (the user takes it: the chat's suggestion, Ask agent): this frame's
   * app's, never a source the page names. Null when the page has none any more; rejects when it fails or is too slow.
   */
  screenItem(): Promise<AppObject | null> {
    const request = ++this.screenAsked
    return new Promise<AppObject | null>((resolve, reject) => {
      const timer = setTimeout(() => settle(() => reject(new Error('The page did not answer.'))), SCREEN_ITEM_MS)
      const settle = (done: () => void) => {
        clearTimeout(timer)
        if (this.screenAsks.delete(request)) done()
      }
      this.screenAsks.set(request, {
        resolve: (item) => settle(() => resolve(item)),
        reject: (err) => settle(() => reject(err))
      })
      this.post({ type: 'screenItem', request })
    })
  }

  dispose() {
    this.closed = true
    // The page is gone: nobody waits for what its agent writes.
    for (const running of this.writes.values()) appsClient.writeCancel(running)
    this.writes.clear()
    for (const { reject } of [...this.screenAsks.values()]) reject(new Error('Renshi closed the page.'))
    releaseEditorKeys(this)
    appsClient.frameFiles(this.files, null)
    if (this.called) appsClient.pageClosed(this.page)
    this.legacyEvents?.()
    for (const off of this.offs.splice(0)) off()
    this.share?.drop(this)
    frames.get(this.key)?.delete(this)
    if (!frames.get(this.key)?.size) frames.delete(this.key)
    this.port.onmessage = null
    this.port.close()
  }

  /** Its iframe has the window's focus (`editor-keys.ts`: only then may it claim a menu key, and get it). */
  focused(): boolean {
    return !this.closed && !!this.ui.focused?.()
  }

  /** For the app's other frames (and the query share). */
  post(message: FrameDown) {
    if (this.closed) return
    // A menu key the page claimed is the user's act, as a press in the page is, for one op (`useKey`).
    if (message.type === 'editorKey') this.keyGiven = { key: message.key, at: performance.now() }
    this.port.postMessage(message)
  }

  /** A session's app items, only the page's own app's: a page sees which sessions hold its items, never another app's. */
  private ownState<S extends Partial<FrameState>>(state: S): S {
    if (!state.sessions) return state
    return {
      ...state,
      sessions: state.sessions.map((s) => {
        if (!s.appItems) return s
        const own = s.appItems.filter((item) => item.from.includes(this.key))
        const { appItems: _all, ...rest } = s
        return own.length ? { ...rest, appItems: own } : rest
      })
    }
  }

  /** The app's `useViewState` values, kept in Renshi's storage. */
  private viewStates(): Record<string, unknown> {
    const prefix = viewStateKey(this.key, '')
    const out: Record<string, unknown> = {}
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)
      if (!name?.startsWith(prefix)) continue
      try {
        out[name.slice(prefix.length)] = JSON.parse(localStorage.getItem(name) ?? 'null') as unknown
      } catch {
        // A value that does not parse reads as unset, as in the window.
      }
    }
    return out
  }

  private async receive(message: unknown) {
    const id = typeof (message as { id?: unknown } | null)?.id === 'number' ? (message as { id: number }).id : undefined
    const parsed = parseFrameOp(message)
    if (!parsed.ok) {
      if (id !== undefined) this.post({ type: 'reply', id, ok: false, error: parsed.error })
      return
    }
    const op = parsed.op
    try {
      const value = await this.run(op)
      if (op.id !== undefined && ASKING_OPS.has(op.op)) this.post({ type: 'reply', id: op.id, ok: true, value })
    } catch (err) {
      if (op.id !== undefined) this.post({ type: 'reply', id: op.id, ok: false, error: errorMessage(err), ...(err instanceof PressNeeded && { code: NEEDS_PRESS }) })
    }
  }

  /** One op, as this frame's app. */
  private async run(op: FrameOp): Promise<unknown> {
    const { calls, ui } = this
    switch (op.op) {
      case 'fetch':
        // In a chat, what may write beyond the app's own database waits for the user's press (`chatPress`).
        if (ui.result?.() && !READS.has((op.request.method ?? 'GET').toUpperCase())) this.chatPress(`fetch with ${op.request.method}`)
        return calls.fetch(op.request)
      case 'fetchDataUrl':
        return calls.fetchDataUrl({ url: op.url, headers: op.headers })
      case 'sql':
        return calls.sql(op.request)
      case 'call':
        // In a chat a server.ts function may send or delete (nothing says it only reads): the user's press only. The
        // page reads with the app's `readOnly` tools (`mcp`), its database (`db`, `useSql`, `useStored`) and fetch's GET.
        if (ui.result?.()) this.chatPress(`server.${op.name}()`, op.grant)
        this.called = true
        return calls.call(op.name, op.args)
      case 'tool':
        this.called = true
        // In a chat, a tool that writes runs on the user's press only: the agent's words may be what the page shows.
        if (ui.result?.()?.writes(op.server, op.name)) this.chatPress(`The tool ${op.name}`, op.grant)
        return calls.tool(op.server, op.name, op.input)
      case 'legacyApi':
        return this.legacyRead(op.name, op.args)
      case 'legacyEvents':
        return this.hearLegacyEvents(op.on)
      case 'report': {
        const { rect, ...rest } = op.report
        const inWindow = rect && ui.windowRect?.(rect)
        return calls.report({ ...rest, ...(inWindow && { rect: inWindow }) })
      }
      case 'startSession': {
        if (!op.item && !op.options.prompt?.trim()) throw new Error('startSession(null, …) needs a prompt.')
        if (op.item?.file) this.pressed('startSession with a file')
        // Sent at once only on the user's press in an installed app's page; else the words wait in the composer, read
        // before they reach the agent (a page on its own, or a preview: the agent's code).
        const { send, ...options } = op.options
        const sends = send && this.source.kind === 'installation' && !!ui.userActed?.()
        return calls.startSession(op.item, sends ? { ...options, send } : options)
      }
      case 'openSession':
        return calls.openSession(op.session, op.chat)
      case 'composeSkill':
        // Writes where the user writes: never of the page's own accord.
        if (!ui.userActed?.()) throw new Error('composeSkill works from the user’s press only: call it in a button’s onClick.')
        return calls.composeSkill(op.skill, op.text)
      case 'attach':
        // A file is written into the session: only on the user's press, as a drag out.
        if (op.item.file) this.pressed('attachToChat with a file')
        return calls.attach(op.item, op.chat)
      case 'addView':
        if (this.source.kind === 'installation') ui.onAddView?.(op.view)
        return
      case 'renameView':
        return calls.renameView(op.view, op.name, op.path)
      case 'removeView':
        return calls.removeView(op.view)
      case 'openAppSettings':
        return calls.openAppSettings()
      // Only on the user's press: a page on its own never opens a dialog or leaves the session.
      case 'openVariables':
        if (ui.userActed?.()) ui.onOpenVariables?.(op.names, op.environment)
        return
      case 'openEnvironments':
        if (ui.userActed?.()) ui.onOpenEnvironments?.()
        return
      case 'openUrl':
        return calls.openUrl(op.url)
      case 'readFile':
        return calls.readFile(op.path)
      case 'showInFiles':
        this.needPress('showInFiles')
        return calls.showInFiles(op.path, op.line)
      case 'showInFolder':
        this.needPress('showInFolder')
        return calls.showInFolder(op.path)
      case 'filePress':
        return this.grantPress()
      case 'picturePress':
        return this.picturePress(op.count)
      case 'webPictures': {
        // SDK 1.6: a fetch beyond the app's hosts, only on the user's paste (or Try again) in this frame, checked now: one
        // fetch a press, so a page cannot fetch again and again while one click's activation lasts. But Try again on
        // what just failed: Renshi cannot tell that click from the paste, and it reaches no new address (`webRetry`).
        if (!this.webRetry(op.urls) && !this.usePress('web')) throw new PressNeeded('webPictures() works once per paste or press of the user in the page.')
        const results = await calls.webPictures(op.urls)
        this.webFailed = { urls: new Set(results.filter((r) => !r.ok).map((r) => r.url)), retries: this.webFailed.retries }
        return results
      }
      case 'saveFile':
        this.pressed('saveFile', op.grant)
        return calls.saveFile(op.file)
      case 'saveFiles':
        this.pressed('saveFiles', op.grant)
        return calls.saveFiles(op.files)
      case 'openFile':
        this.pressed('openFile', op.grant)
        return calls.openFile(op.file)
      case 'setCount':
        return ui.onCount?.(op.count)
      case 'setTitle':
        return ui.onTitle?.(op.title)
      case 'commands':
        return ui.onCommands?.(op.groups)
      case 'shortcuts':
        return ui.onShortcuts?.()
      case 'stored':
        for (const host of frames.get(this.key) ?? []) if (host !== this) host.post({ type: 'stored', name: op.name, value: op.value })
        return
      case 'viewState':
        localStorage.setItem(viewStateKey(this.key, op.name), JSON.stringify(op.value))
        for (const host of frames.get(this.key) ?? []) if (host !== this) host.post({ type: 'viewState', name: op.name, value: op.value })
        return
      case 'query':
        if (!this.share) throw new Error('The page has not started.')
        if (op.step === 'lease') return this.share.lease(this, op.key, op.force)
        return this.share.answer(this, op.key, op.lease, { shared: op.shared, data: op.data, error: op.error } satisfies { shared: boolean } & Omit<SharedQueryState, 'loading'>)
      case 'favicon': {
        // As for a link the agent wrote: an icon Renshi has, else only a site the user gave is asked.
        const known = knownFavicon(op.url)
        if (known !== undefined) return known
        const origin = originOf(op.url)
        return origin && (await userSites()).has(origin) ? loadFavicon(op.url) : null
      }
      case 'browsers':
        return linksClient.browsers()
      case 'defaultBrowser':
        return linksClient.defaultBrowser()
      case 'openIn':
        return linksClient.openIn(op.url, op.app)
      case 'rendered':
        return ui.onRendered?.()
      case 'missing':
        return ui.onMissing?.(op.missing)
      case 'step':
        return ui.onStep?.(op.step)
      case 'location':
        return ui.onLocation?.(op.key, op.type, op.path)
      case 'leave':
        return ui.onLeave?.(op.path)
      case 'focus':
        return ui.grantFocus?.() ?? false
      case 'overlay':
        return ui.onOverlay?.(op.overlay)
      case 'height':
        return ui.onHeight?.(op.height)
      case 'key':
        // A page in a chat sends Renshi no key (one could stand for the user's Enter on a card): its Escape only gives
        // the keyboard back.
        if (ui.result?.()) return op.key === 'Escape' && !op.field ? ui.result()?.onEscape?.() : undefined
        return ui.onKey?.(op)
      case 'history':
        return ui.onHistory?.(op.action)
      case 'modality':
        return ui.onModality?.(op.pointer)
      case 'link':
        return ui.onLink?.(op.href, op.watch)
      case 'openLink':
        return ui.onOpenLink?.(op.href, op.rect)
      case 'dragStart':
        return ui.onDrag?.({ op: 'dragStart', ...(op.item && { object: appObject(op.item, this.source, this.sessionId) }), data: op.data, allowed: op.allowed })
      case 'dragOver':
      case 'drop':
        return ui.onDrag?.({ op: op.op, x: op.x, y: op.y })
      case 'dragLeave':
      case 'dragEnd':
        return ui.onDrag?.({ op: op.op })
      case 'dragInEffect':
        return ui.onDragIn?.(op.effect)
      // ---- SDK 1.6 (docs/architecture/mail-next-plan.md): parsed, then left alone until each wave-1 task builds its own.
      case 'openAccount':
        // A dialog only on the user's press in this frame: a page on its own opens nothing (null, as if cancelled).
        if (!ui.userActed?.()) return null
        return calls.openAccount({ ...(op.account !== undefined && { account: op.account }), ...(op.remove && { remove: true }) })
      case 'screen':
        // B: the commands store keeps it per place (`screenFor(sessionId)`).
        this.shown = op.context
        return ui.onScreen?.(op.context)
      case 'screenItem': {
        // B: the answer to Renshi's request (`screenItem`), made this frame's app's item.
        const waiting = this.screenAsks.get(op.request)
        if (!waiting) return
        if (op.error) return waiting.reject(new Error(op.error))
        return waiting.resolve(op.item && appObject(op.item, this.source, this.sessionId))
      }
      case 'ask': {
        // B: Renshi's Ask agent box (`renderer/ask/AskAgentBox`), only on the user's press or the ⌘J Renshi sent.
        const keyed = this.useKey('ask', ASK_KEY_MS)
        if (!keyed && !ui.userActed?.()) throw new Error('askAgent works only when the user presses something in the page.')
        if (!ui.onAsk) return null
        const object = op.item ? appObject(op.item, this.source, this.sessionId) : null
        return ui.onAsk({
          object,
          screen: object ? null : this.shown,
          ...(op.prompt !== undefined && { prompt: op.prompt }),
          item: () => (object ? Promise.resolve(object) : this.shown ? this.screenItem() : Promise.resolve(null))
        })
      }
      case 'toolCall':
        // C: the call of the result frame; null outside a chat.
        return ui.result?.()?.call ?? null
      case 'chatMessage':
        return this.chatMessage(op.text)
      case 'modelContext': {
        // C: kept with the call, told with the next message (`ChatApps.contextNote`); never a preview's (the agent's code).
        const result = ui.result?.()
        if (!result) throw new Error('chat.setContext works only in a page that shows in a chat.')
        if (this.source.kind !== 'installation') throw new Error('A preview’s page tells the agent nothing.')
        return result.setContext(op.text)
      }
      // D1 writing help: on the user's press or key, main checks the manifest's `write` (`main/page-write.ts`).
      case 'write':
        return this.write(op.request, op.stream, op.id)
      case 'writeCancel': {
        const running = this.writes.get(op.write)
        if (running) appsClient.writeCancel(running)
        return
      }
      case 'writeOutcome':
        // Counted once, for a write this frame made and got an answer to.
        if (this.written.delete(op.write)) trackUi({ event: 'app_write_outcome', outcome: op.outcome })
        return
      case 'editorKeys':
        // While the focus is in this frame (`editor-keys.ts`); the keys come down as `editorKey` if the menu still took them.
        return windowEditorKeys().claim(this, op.keys)
      default:
        return op satisfies never
    }
  }

  /** The writes of this page running (by the op's id: main's name for each), and those answered, not yet counted. */
  private writes = new Map<number, string>()
  private written = new Set<number>()
  /** The menu key sent down (`keyGiven`) is `key`, at most `ms` old: true once, it is used up. */
  private useKey(key: EditorKey, ms: number): boolean {
    const given = this.keyGiven
    if (!given || given.key !== key || performance.now() - given.at > ms) return false
    this.keyGiven = null
    return true
  }

  /**
   * The writing help (SDK 1.6): only on the user's press or key in this page (or a menu key it claimed), one write
   * each (`usePress`), else refused.
   * The answer so far comes down as `writeText` with the op's id when the page streams. Answers a `WriteOutcome`.
   */
  private async write(request: FrameOps['write']['request'], stream: boolean, id: number | undefined): Promise<WriteOutcome> {
    if (id === undefined) throw new Error('write is asked, never told.')
    // ⌘J at an editor's caret opens its Ask bar; a page that writes at once on it uses the key up (no Ask agent then).
    const acted = this.useKey('ask', ACTIVATION_MS) || this.usePress('write')
    if (!acted) return { ok: false, code: 'not-allowed', message: 'write() works only from the user’s press or key in the page, one write a press: call it in a button’s onClick.' }
    const name = `${this.page}:${id}`
    this.writes.set(id, name)
    const off = stream ? appsClient.on('writeText', (e) => e.write === name && this.writes.has(id) && this.post({ type: 'writeText', write: id, text: e.text })) : undefined
    try {
      const outcome = await appsClient.write(this.source, request, name)
      if (outcome.ok) {
        this.written.add(id)
        // A page that never says what the user did keeps only its latest few.
        if (this.written.size > 20) this.written.delete(this.written.values().next().value!)
      }
      return outcome
    } finally {
      off?.()
      this.writes.delete(id)
    }
  }

  /**
   * C (`chat.send`): the user's message in the chat the page shows in, sent only on their press in this frame (one
   * message a press) and from an installed app; else it waits in the message box. One every `CHAT_MESSAGE_EVERY_MS`.
   */
  private async chatMessage(text: string) {
    const result = this.ui.result?.()
    if (!result) throw new Error('chat.send works only in a page that shows in a chat.')
    const now = Date.now()
    if (now - this.lastMessage < CHAT_MESSAGE_EVERY_MS) throw new Error('chat.send sends one message every 3 seconds at most.')
    this.lastMessage = now
    if (this.source.kind !== 'installation' || !this.usePress('send')) return result.draft(text)
    return result.send(text)
  }

  /** The user's press in this page, for one op of `kind`: true once per press (`pressUsed`). */
  private usePress(kind: 'write' | 'send' | 'web'): boolean {
    if (!this.ui.userActed?.()) return false
    const now = performance.now()
    if (now - this.pressUsed[kind] < ACTIVATION_MS) return false
    this.pressUsed[kind] = now
    if (kind === 'web') this.webFailed.retries = 0
    return true
  }

  /** The addresses the last `webPictures` could not fetch, and how many fetches again its press made. */
  private webFailed: { urls: Set<string>; retries: number } = { urls: new Set(), retries: 0 }

  /**
   * Try again right after a fetch failed, on the user's click while the press that fetched is still active: allowed
   * when it asks only for what failed, `WEB_RETRIES` times a press. It reaches no address the press did not.
   */
  private webRetry(urls: string[]): boolean {
    if (!urls.length || !urls.every((url) => this.webFailed.urls.has(url))) return false
    if (this.webFailed.retries >= WEB_RETRIES || !this.ui.userActed?.()) return false
    if (performance.now() - this.pressUsed.web >= ACTIVATION_MS) return false
    this.webFailed.retries++
    return true
  }

  /**
   * A page in a chat draws what the agent wrote (its call's input): what may act beyond the app's own database (a
   * server.ts function, a tool that writes, a fetch that is no GET) runs on the user's press in it only, or on a
   * `picturePress` grant taken on that press (`grant`).
   */
  private chatPress(what: string, grant?: string) {
    if (grant !== undefined && this.usePictureGrant(grant, what)) return
    if (!this.ui.userActed?.()) throw new PressNeeded(`${what}, from a page in a chat, runs only on the user's press: call it in a button's onClick.`)
  }

  /**
   * The grants of pictures pasted, dropped or picked in a chat's page (`picturePress`): each good `uses` times, for
   * `GRANT_MS`, and for one call only, the first that uses it (`what`).
   */
  private pictureGrants = new Map<string, { until: number; uses: number; what?: string }>()

  /**
   * SDK 1.6: the user pasted, dropped or picked `count` pictures in a RichTextEditor. Outside a chat nothing needs a press
   * (null). In a chat their act is the press for the calls that keep them, taken now while it is fresh: the file picker
   * or the bytes' reading may outlast the activation's 5 s. A page cannot make one without the user's act in it.
   */
  private picturePress(count: number): string | null {
    if (!this.ui.result?.()) return null
    if (!this.ui.userActed?.()) throw new PressNeeded('Pictures, in a page in a chat, are added on the user’s paste or pick only.')
    const now = Date.now()
    for (const [id, { until }] of this.pictureGrants) if (until < now) this.pictureGrants.delete(id)
    if (this.pictureGrants.size >= PICTURE_GRANTS_KEPT) this.pictureGrants.delete(this.pictureGrants.keys().next().value!)
    const id = crypto.randomUUID()
    this.pictureGrants.set(id, { until: now + GRANT_MS, uses: count })
    return id
  }

  private usePictureGrant(grant: string, what: string): boolean {
    const kept = this.pictureGrants.get(grant)
    if (!kept || (kept.what !== undefined && kept.what !== what)) return false
    kept.what = what
    if (kept.until < Date.now() || kept.uses <= 1) this.pictureGrants.delete(grant)
    if (kept.until < Date.now()) return false
    kept.uses--
    return true
  }

  /** What moves the user elsewhere happens on their press in this page, never on the page's own. */
  private needPress(name: string) {
    if (!this.ui.userActed?.()) throw new PressNeeded(`${name}() works only when the user presses something in the page.`)
  }

  /**
   * What writes a file or opens one needs the user's press in this frame, on screen (`user-acts.ts`): a page on its own
   * gets this refusal. The press's activation lasts 5 s: the page has the bytes at hand before it asks.
   */
  private pressed(what: string, grant?: string) {
    if (grant !== undefined && this.useGrant(grant)) return
    if (!this.ui.userActed?.()) throw new PressNeeded(`${what} needs the user's press in the page: call it from a click, with the file at hand.`)
  }

  /** Presses taken for a file still on its way (`filePress`): each good once, for `GRANT_MS`. */
  private grants = new Map<string, number>()

  /** The user's press, kept for a file the page is still fetching (a mail's attachment): given only while the press is fresh. */
  private grantPress(): string {
    this.pressed('Opening or saving a file')
    const now = Date.now()
    for (const [id, until] of this.grants) if (until < now) this.grants.delete(id)
    if (this.grants.size >= 8) throw new Error('Too many files waiting for the user’s press.')
    const id = crypto.randomUUID()
    this.grants.set(id, now + GRANT_MS)
    return id
  }

  private useGrant(grant: string): boolean {
    const until = this.grants.get(grant)
    this.grants.delete(grant)
    return until !== undefined && until >= Date.now()
  }

  /** `api` as legacy-api.ts makes it here: its reads, the settings' secret values blanked before they cross. */
  private legacyApi() {
    return (this.legacy ??= legacyApi(legacyHost(() => undefined)))
  }

  /** One of `api`'s kept reads (legacy-api.ts decides what it answers, the git reads only in the user's projects). */
  private legacyRead(name: string, args: unknown[]): Promise<unknown> {
    if (!LEGACY_READS.has(name)) return Promise.reject(new Error(`api.${name} is not available to apps. Use @renshi/app.`))
    return (this.legacyApi()[name] as (...args: unknown[]) => Promise<unknown>)(...args)
  }

  /** `api.onEvent`: Renshi's events go to the page while it listens, as legacy-api.ts gives them (settings blanked here). */
  private hearLegacyEvents(on: boolean) {
    this.legacyEvents?.()
    this.legacyEvents = undefined
    if (!on) return
    const onEvent = this.legacyApi().onEvent as (cb: (event: LegacyApiEvent) => void) => () => void
    this.legacyEvents = onEvent((event) => this.post({ type: 'legacyEvent', event }))
  }
}

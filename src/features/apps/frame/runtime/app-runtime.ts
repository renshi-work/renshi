import type {
  AccountDialogOptions,
  AppAccountInfo,
  AskAgentOptions,
  AskAgentResult,
  AppFile,
  AppModule,
  AttachToChatButtonProps,
  LinkedSession,
  PageChat,
  PageCommandGroup,
  PageToolCall,
  QueryOptions,
  ScreenContext,
  StartSessionOptions,
  ViewSession,
  WriteError,
  WriteErrorCode,
  WriteOptions,
  WriteRequest,
  WriteResult
} from '@renshi/app-sdk'
import { createElement, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react'
import type { AppItemData, AppReport, AppSettingValue, AppSqlRequest, WriteOutcome } from '../../shared'
import { WRITE_CONTEXT_MAX, WRITE_INSTRUCTION_MAX, WRITE_TEXT_MAX } from '../../shared/frame'
import { errorMessage } from '@/lib/errors'
import { toast } from 'sonner'
import { AttachToChatButton, AttachToChatItems } from './AttachToChat'
import { clippedSet } from '../screen'
import { EmbeddedContext } from './embedded'
import { legacyApi } from './legacy-api'
import type { PageLink, RenshiSession, ViewDraft } from './page-link'
import { QueryCache, queryCacheKey } from './query-cache'

/**
 * `@renshi/app` (also `@renshi/inbox`, the POC's name): what an app gets from Renshi besides its components.
 * `fetch` is the browser's, except that it goes through main, which fills in the installation's
 * keys (`{{NAME}}`) and makes the call, so the service's CORS rules do not apply.
 * Then Renshi itself: projects, sessions, starting one, the installation's own SQLite database, its
 * server.ts, and the deprecated `api` (`legacy-api.ts`: its old names, only reads still answering).
 * Everything it asks of Renshi goes through its `PageLink` (page-link.ts): the same code runs in Renshi's window and in the
 * app's own frame.
 */

export type { LinkedSession, ViewSession }

/** A value now, or one on its way. */
type Later<T> = T | Promise<T>

const isPromise = <T,>(value: Later<T>): value is Promise<T> => typeof (value as { then?: unknown } | null)?.then === 'function'

function viewSession(s: RenshiSession): ViewSession {
  return {
    id: s.id,
    title: s.title,
    status: s.waiting ? 'waiting' : s.status,
    unread: s.unread,
    project: s.project,
    createdAt: s.createdAt
  }
}

type RequestLog = AppReport['requests'][number]

/** One running app's runtime: its own report, refresh counter and saved state. */
export class AppRuntime {
  private errors: string[] = []
  private requests: RequestLog[] = []
  private rendered = false
  private refreshCount = 0
  private refreshListeners = new Set<() => void>()
  private reportTimer: ReturnType<typeof setTimeout> | null = null
  private quietTimer: ReturnType<typeof setTimeout> | null = null
  private element: HTMLElement | null = null
  /** Bumped whenever the app's database changes (main says so), so useData and useSql read again. */
  private dataVersion = 0
  private dataListeners = new Set<() => void>()
  private dataOff?: () => void
  private dataHeardBefore = false
  /** The answers of useQuery's keyed queries, shared with the installation's other pages once a build runs. */
  private queries = new QueryCache('')

  constructor(readonly link: PageLink) {}

  /** The element the view renders in (its place on screen goes in the report). */
  attach(element: HTMLElement | null) {
    this.element = element
  }

  // ---- the report main reads for check_app ----

  private send(settled: boolean) {
    const rect = this.element?.getBoundingClientRect()
    this.link.report({
      at: Date.now(),
      settled,
      errors: this.errors.slice(-30),
      requests: this.requests.slice(-60),
      ...(rect && rect.width > 0 && { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } })
    })
  }

  private changed() {
    this.reportTimer ??= setTimeout(() => {
      this.reportTimer = null
      this.send(false)
    }, 250)
    if (this.quietTimer) clearTimeout(this.quietTimer)
    this.quietTimer = setTimeout(() => {
      // Only this build's requests: one of the build before may end now.
      if (this.rendered && this.requests.every((r) => r.ms !== undefined)) this.send(true)
    }, 900)
  }

  /** A new build (`build` names it) is about to render: forget what the previous one did. */
  reset(build: string) {
    this.errors = []
    this.requests = []
    this.rendered = false
    this.queries = this.link.queries(build)
  }

  didRender() {
    this.rendered = true
    this.changed()
  }

  error(message: string) {
    this.errors.push(message)
    this.changed()
  }

  /** The host shows (again, after an <Activity> hid it): the app hears its other pages' useStored writes. */
  start() {
    this.live = true
    this.hearing.off ??= this.hearing.on?.()
  }

  /** The host is gone or hidden. */
  dispose() {
    this.live = false
    if (this.reportTimer) clearTimeout(this.reportTimer)
    if (this.quietTimer) clearTimeout(this.quietTimer)
    this.hearing.off?.()
    this.hearing.off = undefined
  }

  private live = true
  private hearing: { on?: () => () => void; off?: () => void } = {}

  /** Set by the module (each build makes one): `on` starts hearing the same app's other pages' useStored writes. */
  hearStored(on: () => () => void) {
    this.hearing.off?.()
    this.hearing = { on, off: this.live ? on() : undefined }
  }

  // ---- refresh (Reload in Renshi's row, data the agent changed) ----

  refresh() {
    this.queries.stale(true)
    this.refreshCount++
    for (const l of this.refreshListeners) l()
  }

  subscribeRefresh = (listener: () => void) => {
    this.refreshListeners.add(listener)
    return () => void this.refreshListeners.delete(listener)
  }

  refreshes = () => this.refreshCount

  /** The page is about to open again after it said its item is missing: what it read of it is asked anew. */
  forget() {
    this.queries.forget()
  }

  private subscribeData = (listener: () => void) => {
    this.dataListeners.add(listener)
    // Nothing heard while no page read (a host an <Activity> hid): read again, the database may have changed.
    if (!this.dataOff && this.dataHeardBefore) this.dataVersion++
    this.dataHeardBefore = true
    this.dataOff ??= this.link.onData(() => {
      this.dataVersion++
      for (const l of this.dataListeners) l()
    })
    return () => {
      this.dataListeners.delete(listener)
      if (this.dataListeners.size) return
      this.dataOff?.()
      this.dataOff = undefined
    }
  }

  // ---- the module ----

  module() {
    return moduleOf(this)
  }

  /** For moduleOf only. */
  internals() {
    return {
      log: (entry: RequestLog) => {
        this.requests.push(entry)
        this.changed()
      },
      done: () => {
        this.changed()
      },
      subscribeRefresh: this.subscribeRefresh,
      refreshCount: this.refreshes,
      subscribeData: this.subscribeData,
      dataVersion: () => this.dataVersion,
      queries: () => this.queries
    }
  }
}

/** `api` of `@renshi/app` is deprecated (SDK 1): said once per launch, the first time an app reads it. */
let apiWarned = false

function moduleOf(runtime: AppRuntime) {
  const self = runtime.internals()
  const link = runtime.link
  /** A request in the report check_app reads, from its start to its end. */
  const logged = async <T>(method: string, url: string, send: (entry: RequestLog) => Promise<T>): Promise<T> => {
    const entry: RequestLog = { method, url }
    self.log(entry)
    const started = performance.now()
    try {
      return await send(entry)
    } catch (err) {
      entry.error = errorMessage(err)
      throw new TypeError(`fetch ${method} ${url}: ${entry.error}`, { cause: err })
    } finally {
      entry.ms = Math.round(performance.now() - started)
      self.done()
    }
  }
  const headersOf = (init: RequestInit) => Object.fromEntries(new Headers(init.headers))
  const viewFetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = (init.method ?? 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : init.body == null ? undefined : JSON.stringify(init.body)
    return logged(method, url, async (entry) => {
      const res = await link.fetch({ url, method, headers: headersOf(init), body })
      entry.status = res.status
      const empty = res.status === 204 || res.status === 205 || res.status === 304
      return new Response(empty ? null : res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
    })
  }
  /** A picture only the app's keys open, as a `data:` URL for an `<img>`. */
  const fetchDataUrl = (url: string, init: Pick<RequestInit, 'headers'> = {}): Promise<string> =>
    logged('GET', url, async (entry) => {
      const picture = await link.fetchDataUrl({ url, headers: headersOf(init) })
      entry.status = 200
      return picture
    })

  /**
   * Runs `load` now, again when `deps` change, on reload() and on Reload in Renshi's row. With `key`, the answer is the
   * installation's (query-cache.ts): every page asking the same key and deps shows it at once and asks again quietly
   * (not within `fresh` ms), one question at a time.
   */
  function useQuery<T>(load: () => Promise<T>, deps: unknown[] = [], options: QueryOptions = {}) {
    const refreshed = useSyncExternalStore(self.subscribeRefresh, self.refreshCount)
    const [reloads, setReloads] = useState(0)
    const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
    const queries = self.queries()
    const cached = options.key === undefined ? undefined : queryCacheKey(options.key, deps)
    const subscribe = useCallback((listener: () => void) => (cached === undefined ? () => {} : queries.subscribe(cached, listener)), [queries, cached])
    const shared = useSyncExternalStore(subscribe, () => (cached === undefined ? undefined : queries.state(cached)))
    // The reload() count this page last asked with: a new one asks even a fresh answer again.
    const asked = useRef<number | undefined>(undefined)
    const fresh = options.fresh ?? 0
    const logged = () =>
      load().catch((err: unknown) => {
        runtime.error(`useQuery: ${errorMessage(err)}`)
        throw err
      })
    useEffect(() => {
      if (cached !== undefined) {
        const force = asked.current !== undefined && asked.current !== reloads
        asked.current = reloads
        void queries.fetch(cached, logged, { fresh, force })
        return
      }
      let live = true
      setState((s) => ({ ...s, loading: true }))
      logged().then(
        (data) => live && setState({ data, loading: false }),
        (err) => live && setState((s) => ({ ...s, error: errorMessage(err), loading: false }))
      )
      return () => {
        live = false
      }
      // The caller's deps decide, like useEffect's.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refreshed, reloads, queries, cached, ...deps])
    const reload = () => setReloads((n) => n + 1)
    return shared ? { ...(shared as { data?: T; error?: string; loading: boolean }), reload } : { ...state, reload }
  }

  /** Like useState, kept for this view across launches (collapsed groups, a filter…). */
  function useViewState<T>(name: string, initial: T): [T, (value: T) => void] {
    const [value, setValue] = useState<T>(() => {
      const saved = link.readViewState(name)
      return saved === undefined ? initial : (saved.value as T)
    })
    return [
      value,
      (next: T) => {
        setValue(next)
        link.writeViewState(name, next)
      }
    ]
  }

  /** The sessions already on an item: it is in one of their messages. */
  function useLinkedSessions(): (item: { key: string }) => LinkedSession[] {
    const list = link.useSessions()
    return (item) => {
      return list
        .filter((s) => s.appItems?.some((a) => a.key === item.key && a.from.includes(link.appKey)))
        .map((s) => ({ id: s.id, title: s.title, status: s.waiting ? 'waiting' : s.status, unread: s.unread }))
    }
  }

  // ---- the view's own database ----

  const sql = async (req: AppSqlRequest) => {
    const entry: RequestLog = { method: 'SQL', url: req.sql.replace(/\s+/g, ' ').slice(0, 160) }
    self.log(entry)
    const started = performance.now()
    try {
      const result = await link.sql(req)
      entry.status = 200
      return result
    } catch (err) {
      entry.error = errorMessage(err)
      throw new Error(`${req.sql.slice(0, 80)}: ${entry.error}`, { cause: err })
    } finally {
      entry.ms = Math.round(performance.now() - started)
      self.done()
    }
  }
  const db = {
    query: async <T = Record<string, unknown>>(text: string, params?: AppSqlRequest['params']) => (await sql({ op: 'query', sql: text, params })) as T[],
    run: async (text: string, params?: AppSqlRequest['params']) =>
      (await sql({ op: 'run', sql: text, params })) as { changes: number; lastInsertRowid: number },
    exec: async (text: string) => void (await sql({ op: 'exec', sql: text }))
  }

  /** useQuery for the app's own data: `load` runs again whenever its database changes, from any of its pages. It must not write. */
  function useData<T>(load: () => Promise<T>, deps: unknown[] = []) {
    const version = useSyncExternalStore(self.subscribeData, self.dataVersion)
    return useQuery(load, [version, ...deps])
  }

  /** Rows of a query, read again whenever the database changes. */
  function useSql<T = Record<string, unknown>>(text: string, params: AppSqlRequest['params'] = [], deps: unknown[] = []) {
    return useData(() => db.query<T>(text, params), [text, JSON.stringify(params), ...deps])
  }

  // `vqa_kv` keeps its vQA name: every app's database made before the rename has it, and server.ts files read it.
  const KV = 'CREATE TABLE IF NOT EXISTS vqa_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)'
  let kvReady: Promise<void> | null = null
  const kv = () => (kvReady ??= db.exec(KV))
  const stored = new Map<string, unknown>()
  const storedListeners = new Map<string, Set<() => void>>()
  // A value saved by another page of the same installation (its settings page, a view in the sidebar) shows here at once.
  const hear = (name: string, value: unknown) => {
    stored.set(name, value)
    for (const l of storedListeners.get(name) ?? []) l()
  }
  // A rebuild makes the module again: the old one stops hearing. Hidden, it hears nothing: shown again, it reads its
  // values again in case another page changed them meanwhile.
  let heard = false
  runtime.hearStored(() => {
    const off = link.hearStored(hear)
    if (heard) void reread()
    heard = true
    return off
  })
  const reread = async () => {
    const names = [...stored.keys()]
    if (!names.length) return
    try {
      await kv()
      const rows = await db.query<{ key: string; value: string }>(`SELECT key, value FROM vqa_kv WHERE key IN (${names.map(() => '?').join(', ')})`, names)
      for (const row of rows) if (JSON.stringify(stored.get(row.key)) !== row.value) hear(row.key, JSON.parse(row.value))
    } catch (err) {
      runtime.error(`useStored: ${errorMessage(err)}`)
    }
  }

  /** Like useState, kept in the view's database (shared by its pages; server.ts reads table vqa_kv). */
  function useStored<T>(name: string, initial: T): [T, (value: T) => void, boolean] {
    const [, rerender] = useState(0)
    const [loaded, setLoaded] = useState(stored.has(name))
    useEffect(() => {
      const listeners = storedListeners.get(name) ?? new Set()
      storedListeners.set(name, listeners)
      const wake = () => rerender((n) => n + 1)
      listeners.add(wake)
      if (!stored.has(name)) {
        void kv()
          .then(() => db.query<{ value: string }>('SELECT value FROM vqa_kv WHERE key = ?', [name]))
          .then((rows) => {
            if (!stored.has(name) && rows[0]) stored.set(name, JSON.parse(rows[0].value))
            setLoaded(true)
            for (const l of listeners) l()
          })
          .catch((err) => runtime.error(`useStored(${name}): ${errorMessage(err)}`))
      }
      return () => void listeners.delete(wake)
    }, [name])
    const value = (stored.has(name) ? stored.get(name) : initial) as T
    const set = (next: T) => {
      link.publishStored(name, next, hear)
      void kv()
        .then(() => db.run('INSERT INTO vqa_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [name, JSON.stringify(next)]))
        .catch((err) => runtime.error(`useStored(${name}): ${errorMessage(err)}`))
    }
    return [value, set, loaded]
  }

  /** The view's server.ts: `await server.assign(key, project)` runs its exported function in main. */
  const server = new Proxy({} as Record<string, (...args: unknown[]) => Promise<unknown>>, {
    get: (_t, name) => {
      if (typeof name !== 'string' || name === 'then') return undefined
      return async (...args: unknown[]) => {
        const entry: RequestLog = { method: 'CALL', url: `server.${name}` }
        self.log(entry)
        const started = performance.now()
        try {
          const result = await link.call(name, args)
          entry.status = 200
          return result
        } catch (err) {
          entry.error = errorMessage(err)
          throw new Error(`server.${name}: ${entry.error}`, { cause: err })
        } finally {
          entry.ms = Math.round(performance.now() - started)
          self.done()
        }
      }
    }
  })

  /** The tools of the app's own servers: `await mcp.tests.run_tests({ all: true })` runs it in the app's program, input checked there. */
  const mcp = new Proxy({} as Record<string, Record<string, (input?: object) => Promise<unknown>>>, {
    get: (_s, server) => {
      if (typeof server !== 'string' || server === 'then') return undefined
      return new Proxy({}, {
        get: (_t, name) => {
          if (typeof name !== 'string' || name === 'then') return undefined
          return async (input: object = {}) => {
            const entry: RequestLog = { method: 'CALL', url: `mcp.${server}.${name}` }
            self.log(entry)
            const started = performance.now()
            try {
              const result = await link.tool(server, name, input)
              entry.status = 200
              return result
            } catch (err) {
              entry.error = errorMessage(err)
              throw new Error(`mcp.${server}.${name}: ${entry.error}`, { cause: err })
            } finally {
              entry.ms = Math.round(performance.now() - started)
              self.done()
            }
          }
        }
      })
    }
  })

  /** The item as the app gave it: Renshi adds where it comes from (the app and installation). */
  const itemOf = (item: AppItemData): AppItemData => {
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
      ...(files?.length && { files: [...files] }),
      ...(image && { image }),
      // Checked by the parent (`frame.ts`): a count.
      ...(typeof problems === 'number' && problems > 0 && { problems }),
      ...(file && { file: fileOf(file) }),
      // SDK 1.6: a selection or a search, cut to its limits (the parent checks the rest, `frame.ts`).
      ...(set && { set: clippedSet(set) })
    }
  }
  /**
   * Into the chat named, else the one on screen; `'new'`, or neither, starts a session with it. Into a chat not on screen,
   * the page stays: "Attached" names the chat, with Open.
   */
  const attachToChat = (item: AppItemData, chat?: string) => {
    link
      .attach(itemOf(item), chat)
      .then((done) => {
        if (done && !done.shown)
          toast('Attached', { description: done.name, action: { label: 'Open', onClick: () => link.openSession(done.session, done.chat) } })
      })
      .catch((err) => runtime.error(`attachToChat: ${errorMessage(err)}`))
  }

  /** "Attach to chat" for a DropdownMenu: one item when its press has one place to go, else a submenu of the chats in progress. */
  function AttachToChatMenuItem({ object }: { object: AppItemData }) {
    return createElement(AttachToChatItems, { chats: link.useChats(), onAttach: (chat?: string) => attachToChat(object, chat) })
  }

  /** "Attach to chat" as a button (SDK 1.3): a new session with the item, the chat on screen, or a menu of the chats in progress. */
  function AttachToChatButtonOf({ item, size, variant, iconOnly }: AttachToChatButtonProps) {
    return createElement(AttachToChatButton, { chats: link.useChats(), onAttach: (chat?: string) => attachToChat(item, chat), kind: item.kind, size, variant, iconOnly })
  }

  /**
   * What the page can do now (SDK 1.3), declared again each render: the runs stay here (`PageCommands`), the rest goes to
   * Renshi when it changed. Unmounted or hidden (an <Activity>), they go. A run that fails goes in the page's report.
   */
  function useCommands(groups: PageCommandGroup[]) {
    const commands = link.commands
    const [slot] = useState(() => commands.slot())
    useEffect(() => {
      commands.set(
        slot,
        groups.map((group) => ({
          title: group.title,
          commands: group.commands.map((command) => ({
            ...command,
            run: () => {
              try {
                void Promise.resolve(command.run()).catch((err: unknown) => runtime.error(`useCommands(${command.id}): ${errorMessage(err)}`))
              } catch (err) {
                runtime.error(`useCommands(${command.id}): ${errorMessage(err)}`)
              }
            }
          }))
        }))
      )
    })
    useEffect(() => () => commands.drop(slot), [commands, slot])
  }

  /**
   * What the page shows now (SDK 1.6): one per page, the last mounted that says something wins (`frame/screen.ts`).
   * Declared again each render; its `item` is asked only when the user takes it. Unmounted or hidden, it goes.
   */
  function useScreenContext(context: ScreenContext | null) {
    const screen = link.screen
    const [slot] = useState(() => screen.slot())
    useEffect(() => {
      screen.set(
        slot,
        context && {
          ...context,
          item: async () => {
            try {
              return await context.item()
            } catch (err) {
              runtime.error(`useScreenContext: ${errorMessage(err)}`)
              throw err
            }
          }
        }
      )
    })
    useEffect(() => () => screen.drop(slot), [screen, slot])
  }

  /**
   * Renshi's Ask agent box over the page (SDK 1.6), from the user's press: the item given, else what is on screen (Renshi
   * asks the page for it), with the words. The chat it went to, null when the user closed it.
   */
  const askAgent = async (options: AskAgentOptions = {}): Promise<AskAgentResult | null> => {
    const asked = await link.ask(options.item ? itemOf(options.item) : undefined, options.prompt)
    return asked && { session: asked.session, chat: asked.chat }
  }

  /**
   * A file given at once, or a promise of it (a mail's attachment still downloading): then the press is taken now, while
   * it is fresh, and the file goes when it arrived.
   */
  function withPress<T, R>(value: Later<T>, send: (got: T, grant?: string) => Promise<R>): Promise<R> {
    if (!isPromise(value)) return send(value)
    const grant = link.filePress()
    return Promise.all([value, grant]).then(([got, granted]) => send(got, granted))
  }

  let hostApi: object | undefined

  return {
    fetch: viewFetch,
    fetchDataUrl,
    useQuery,
    useViewState,
    useRefresh: () => useSyncExternalStore(self.subscribeRefresh, self.refreshCount),
    /**
     * A new session, its first message in the composer: the item's pill, then `prompt` (sent at once with `send`).
     * Resolves to the session's id (undefined when none could start). The app's server.ts hears of it (`onSession`).
     */
    startSession: (item: AppItemData | null, options: StartSessionOptions = {}) => {
      if (!item && !options.prompt?.trim()) throw new Error('startSession(null, …) needs a prompt.')
      return link.startSession(item ? itemOf(item) : null, options)
    },
    openSession: (id: string) => link.openSession(id),
    /** The call of one of the app's own skills, in the message box of the chat on screen: the user sends it. */
    composeSkill: (name: string, options: { text?: string } = {}) => link.composeSkill(name, options.text),
    /**
     * Props that make an element draggable onto a chat's message box: `<div {...draggable(issue)}>`. The marker is what
     * the item highlight (Settings → Appearance) draws on.
     */
    draggable: (item: AppItemData) => ({
      draggable: true,
      'data-renshi-item': '' as const,
      onDragStart: (e: DragEvent) => link.dragStart(itemOf(item), e.dataTransfer),
      onDragEnd: () => link.dragEnd()
    }),
    /** Into the chat given, else the one on screen, else a new session with it. */
    attachToChat,
    /** "Attach to chat" for a DropdownMenu (not a ContextMenu): one item, else a submenu of "New session" and the chats in progress. */
    AttachToChatMenuItem,
    AttachToChatButton: AttachToChatButtonOf,
    /** Whether a chat is on screen: where `attachToChat` goes. */
    useChatOnScreen: () => link.useChatOnScreen(),
    useCommands,
    useLinkedSessions,
    useAppViews: () => link.useViews(),
    /** Opens Renshi's Add view dialog, filled in: the user adds the view. */
    addAppView: (view: ViewDraft) => link.addView(view),
    renameAppView: async (id: string, name: string, path?: string) => {
      if (name.trim()) await link.renameView(id, name, path)
    },
    removeAppView: (id: string) => link.removeView(id),
    /** The installation's page in Settings, where its key is changed. */
    openAppSettings: () => link.openAppSettings(),
    openVariables: (names: string[], environment?: string) => link.openVariables(names, environment),
    openEnvironments: () => link.openEnvironments(),
    openUrl: (url: string) => link.openUrl(url),
    /** The address of one of the app's pictures, videos or sounds. Asked while rendering, never kept: it ends with the page. */
    fileUrl: (path: string) => link.fileUrl(path),
    /** One of the app's text files, up to 1 MB. */
    readFile: (path: string) => link.readFile(path),
    /** A file of the session the page shows in, in its Files tab, at a line. */
    showInFiles: (path: string, options?: { line?: number }) => link.showInFiles(path, options?.line),
    showInFolder: (path: string) => link.showInFolder(path),
    /** SDK 1.4: Renshi's Save dialog, the name proposed; false when the user cancels. From a press, the bytes at hand. */
    saveFile: (file: Later<AppFile>) => withPress(file, (got, grant) => link.saveFile(fileOf(got), grant)),
    /** SDK 1.4: a folder the user picks, each file under a free name. */
    saveFiles: (files: Later<AppFile[]>) => withPress(files, (got, grant) => link.saveFiles(got.map(fileOf), grant)),
    /** SDK 1.4: a document or a picture in the computer's app for its kind; rejects any other kind ("Save it to open it"). */
    openFile: (file: Later<AppFile>) => withPress(file, (got, grant) => link.openFile(fileOf(got), grant)),
    /**
     * Whether the page shows inside Renshi's Notifications screen: AppToolbar draws nothing there, a link to another page
     * opens the app full window, and the page must leave the keyboard alone (no window-level key handlers).
     */
    useEmbedded: () => useContext(EmbeddedContext),
    setCount: (count: number | undefined) => link.setCount(count),
    /** The page's title: the name a view of this page starts with ("Add as view"). */
    setTitle: (title: string | undefined) => link.setTitle(title),
    useProjects: () => link.useProjects(),
    /** The project the view is being built in (its preview), else undefined. */
    get currentProject() {
      return link.currentProject()
    },
    useSession: () => link.useSession(),
    useSessions: (): ViewSession[] => viewSessionList(link.useSessions()),
    /** A setting of the app Renshi draws (manifest `settings` as a list), followed: for the project of the session the page shows in. */
    useSetting: <T extends AppSettingValue>(id: string) => link.useSetting(id) as T | undefined,
    db,
    useData,
    useSql,
    useStored,
    server,
    mcp,
    // ---- SDK 1.6 (docs/architecture/mail-next-plan.md).
    // A: the installation's accounts, pushed in `FrameState` (`accountInfos`: never a secret).
    useAccounts: (): AppAccountInfo[] => link.useAccounts(),
    /** Renshi's dialog for an account: add (none named), change, or remove; only from the user's press (else null). */
    openAccountDialog: (options: AccountDialogOptions = {}): Promise<string | null> => link.openAccount(options),
    // B screen context (ops `screen` / `screenItem`, `frame/screen.ts`)
    useScreenContext,
    // B Ask agent (op `ask`, on the user's press)
    askAgent,
    // C own-tool pages (op `toolCall`, down `toolCall`: `tool-call.ts`)
    useToolCall: <Data = unknown>(): PageToolCall<Data> | undefined => (link.chatPage ?? NO_CHAT_PAGE).useToolCall() as PageToolCall<Data> | undefined,
    // C own-tool pages (ops `chatMessage`, `modelContext`)
    chat: link.chatPage ? { send: link.chatPage.send, setContext: link.chatPage.setContext } : NO_CHAT,
    // C own-tool pages (`FrameState.chatWorking`)
    useChatWorking: () => (link.chatPage ?? NO_CHAT_PAGE).useWorking(),
    // D1 writing help (ops `write`, `writeCancel`, down `writeText`)
    write: (request: WriteRequest, options?: WriteOptions) => pageWrite(link, request, options),
    /**
     * Deprecated (SDK 1): every name it had, only the reads answering (`legacyApi`); says so once.
     */
    get api() {
      if (!apiWarned) {
        apiWarned = true
        console.warn('@renshi/app: `api` is deprecated and will not be in SDK 2. Use the other members of @renshi/app.')
      }
      return (hostApi ??= legacyApi(link.legacy((message) => runtime.error(message))))
    }
  } satisfies AppModule
}

/** A link without a chat's page (Renshi's window, tests): no call, never working. */
const NO_CHAT_PAGE = { useToolCall: () => undefined, useWorking: () => false }

/** A link without a chat's page: nothing to send, nothing to tell (in a frame the parent refuses them outside a chat). */
const NO_CHAT: PageChat = {
  send: () => Promise.reject(new Error('chat.send works only in a page that shows in a chat.')),
  setContext: () => {}
}

/** `write`'s rejection: an Error with its `WriteErrorCode`. */
export const writeError = (code: WriteErrorCode, message: string): WriteError => Object.assign(new Error(message), { code })

/** Why `write` cannot ask this (SDK 1.6 limits, `shared/frame.ts`), as its rejection; undefined when it can. */
export function writeRequestProblem(request: WriteRequest): WriteError | undefined {
  if (!request || typeof request.instruction !== 'string' || !request.instruction.trim()) return writeError('failed', 'write() needs an instruction: what to write.')
  if (request.format !== 'html') return writeError('failed', "write() writes HTML only: give format: 'html'.")
  const context = (request.context ?? []).reduce((sum, part) => sum + (part?.label?.length ?? 0) + (part?.text?.length ?? 0), 0)
  if (request.instruction.length > WRITE_INSTRUCTION_MAX) return writeError('too-long', `The instruction is over ${WRITE_INSTRUCTION_MAX} characters.`)
  if ((request.text?.length ?? 0) > WRITE_TEXT_MAX) return writeError('too-long', `The text is over ${WRITE_TEXT_MAX} characters.`)
  if (context > WRITE_CONTEXT_MAX) return writeError('too-long', `The context is over ${WRITE_CONTEXT_MAX} characters in all.`)
  return undefined
}

/**
 * `write` of `@renshi/app` (SDK 1.6): the limits checked here, then Renshi asks the user's agent (only on the user's
 * press or key, only for an app with `write`: the parent and main decide). A refusal rejects with its `WriteErrorCode`.
 */
export async function pageWrite(link: Pick<PageLink, 'write'>, request: WriteRequest, options: WriteOptions = {}): Promise<WriteResult> {
  const { signal, onText } = options
  if (signal?.aborted) throw writeError('canceled', 'Stopped.')
  const problem = writeRequestProblem(request)
  if (problem) throw problem
  const { instruction, text, context, format, preset } = request
  let outcome: WriteOutcome
  try {
    outcome = await link.write(
      { instruction, format, ...(text !== undefined && { text }), ...(context && { context: context.map(({ label, text: part }) => ({ label, text: part })) }), ...(preset && { preset }) },
      { signal, ...(onText && { onText }) }
    )
  } catch (err) {
    throw writeError('failed', errorMessage(err))
  }
  if (!outcome.ok) throw writeError(outcome.code, outcome.message)
  return { html: outcome.html, agent: outcome.agent }
}

/** A page's file, its own fields only, the bytes as given (main checks them). */
const fileOf = ({ name, type, data }: AppFile): AppFile => ({ name, data, ...(type !== undefined && { type }) })

const viewSessions = new WeakMap<RenshiSession[], ViewSession[]>()
/** The same array for the same sessions, so a view's effects on it run only when they change. */
function viewSessionList(list: RenshiSession[]): ViewSession[] {
  let out = viewSessions.get(list)
  if (!out) {
    out = list.map(viewSession)
    viewSessions.set(list, out)
  }
  return out
}

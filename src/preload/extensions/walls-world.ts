/**
 * The `messages` wall's side in an extension (task C, docs/architecture/browser-extensions-plan.md), run in the
 * extension's own world (its service worker's or page's) before its code: `wallChromeApis` is handed to
 * `contextBridge.executeInMainWorld` by `walls.ts` beside it, so it is self-contained (no closure over this module).
 *
 * For the tabs main names (those of a browser a chat controls, for an extension agents can't use) it:
 * - drops `runtime.onMessage` / `onConnect` (and their External kinds) from them, a port closed;
 * - refuses `tabs.*` / `scripting.*` / `debugger.*` / `webNavigation.getFrame*` / `pageCapture` / `tabCapture` aimed
 *   at them, an implicit tab (the active one) checked too;
 * - drops `webNavigation`, `webRequest`, `contextMenus.onClicked`, `action.onClicked` events of them;
 * - strips `url`, `title`, `favIconUrl`, `pendingUrl` from them in `tabs.query` / `get` / … results, `windows.*`
 *   results and tab events (a query filtering by `url` or `title` leaves them out: the filter would tell).
 * Electron gives no per-tab host permissions: this is Chrome's per-site access done by hand.
 */

/** The channels between main (`main/extensions/walls.ts`) and this preload. */
export const WALL_CHANNELS = {
  /** main → a worker: the walled tab ids, on every change. */
  push: 'renshi-ext-wall',
  /** a worker → main (invoke): the walled tab ids now. */
  ask: 'renshi-ext-wall-get',
  /** a frame → main (sync): the walled tab ids now (a frame has no object main can push to). */
  askSync: 'renshi-ext-wall-sync'
} as const

/** The refusal an extension's call gets: the same words for every API. */
export const WALL_REFUSAL = 'Renshi: this tab is not available to the extension.'

/** What the wall asks the preload, across the context bridge. */
export interface WallBridge {
  /** The tab is walled off from this extension; undefined while not known yet (a worker before main's first answer). */
  blocked(tabId: number): boolean | undefined
  /** Resolves once `blocked` knows. */
  known(): Promise<void>
}

/** Wraps the extension's `chrome` (and `browser`) APIs; again on the same objects: nothing more. */
export function wallChromeApis(bridge: WallBridge): void {
  const g = globalThis as unknown as Record<string | symbol, unknown> & { chrome?: unknown; browser?: unknown }
  type Api = Record<string, unknown>
  type Fn = (...args: unknown[]) => unknown
  const REFUSAL = 'Renshi: this tab is not available to the extension.'
  const STRIP = ['url', 'title', 'favIconUrl', 'pendingUrl']
  const mark = Symbol.for('renshi.extension-walls')
  const done = (g[mark] as WeakSet<object> | undefined) ?? new WeakSet<object>()
  g[mark] = done
  /** Each wrapper's original (the implicit tab is looked up with the extension's own `tabs.query`). */
  const originals = new WeakMap<object, Fn>()
  const warn = (line: string) => {
    try {
      console.warn('[renshi wall] ' + line)
    } catch {
      /* no console */
    }
  }
  const isObject = (v: unknown): v is Api => !!v && typeof v === 'object'
  const walled = (id: unknown) => typeof id === 'number' && bridge.blocked(id) === true
  const unknown = (id: unknown) => typeof id === 'number' && bridge.blocked(id) === undefined
  const isTab = (v: unknown): v is Api => isObject(v) && typeof v.id === 'number' && ('windowId' in v || 'index' in v)
  const stripTab = (tab: unknown) => {
    if (!isTab(tab) || !walled(tab.id)) return tab
    const out: Api = { ...tab }
    for (const key of STRIP) delete out[key]
    return out
  }
  /** A result of tabs or windows: walled tabs stripped (a window's `tabs` too). */
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip)
    if (isTab(value)) return stripTab(value)
    if (isObject(value) && Array.isArray(value.tabs)) return { ...value, tabs: value.tabs.map(stripTab) }
    return value
  }

  /** The tab ids a call aims at; `active` when it names none (the active tab of the current window is meant). */
  type Aim = (args: unknown[]) => unknown[] | 'active' | { window: unknown }
  const tabArg: Aim = (args) => (typeof args[0] === 'number' ? [args[0]] : Array.isArray(args[0]) ? args[0] : 'active')
  const tabIdsArg: Aim = (args) => (Array.isArray(args[0]) ? args[0] : [args[0]])
  const target: Aim = (args) => {
    const t = isObject(args[0]) ? args[0].target : undefined
    return [isObject(t) ? t.tabId : undefined]
  }
  const debuggee: Aim = (args) => [isObject(args[0]) ? args[0].tabId : undefined]
  const details: Aim = (args) => [isObject(args[0]) ? args[0].tabId : undefined]

  /** The tabs a call aims at, the implicit one looked up with the extension's own (unwrapped) query. */
  const resolve = async (aim: ReturnType<Aim>, query: Fn | undefined): Promise<unknown[]> => {
    if (Array.isArray(aim)) return aim
    if (!query) return []
    const info = aim === 'active' ? { active: true, currentWindow: true } : { active: true, windowId: aim.window }
    try {
      const tabs = (await query(info)) as Api[] | undefined
      return (tabs ?? []).map((t) => t.id)
    } catch {
      return []
    }
  }

  /**
   * Replaces `api[name]`: refused when it aims at a walled tab (`aim`), its result stripped (`post`). Callback or
   * promise, as the extension called it.
   */
  const guard = (api: unknown, name: string, aim: Aim | null, post: ((value: unknown, args: unknown[]) => unknown) | null, query?: Fn) => {
    if (!isObject(api)) return
    const f = api[name]
    if (typeof f !== 'function' || done.has(f)) return
    const original = f as Fn
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const last = args[args.length - 1]
      const callback = typeof last === 'function' ? (last as Fn) : null
      const callArgs = callback ? args.slice(0, -1) : args
      const check = async () => {
        await bridge.known()
        if (!aim) return false
        const ids = await resolve(aim(callArgs), query)
        const hit = ids.find(walled)
        if (hit === undefined) return false
        warn(`${name} on tab ${hit} refused`)
        return true
      }
      if (callback) {
        void check().then((refused) => {
          if (refused) return callback()
          original.apply(this, [...callArgs, (...results: unknown[]) => callback(...(post ? [post(results[0], callArgs), ...results.slice(1)] : results))])
        })
        return undefined
      }
      return check().then(async (refused) => {
        if (refused) throw new Error(REFUSAL)
        const result = await original.apply(this, callArgs)
        return post ? post(result, callArgs) : result
      })
    }
    done.add(wrapped)
    originals.set(wrapped, original)
    try {
      Object.defineProperty(api, name, { configurable: true, enumerable: true, writable: true, value: wrapped })
    } catch (e) {
      warn(`cannot guard ${name}: ${e}`)
    }
  }

  /** `tabs.connect` answers a port at once: refused, a port already closed. */
  const guardConnect = (api: unknown) => {
    if (!isObject(api) || typeof api.connect !== 'function' || done.has(api.connect)) return
    const original = api.connect as Fn
    const event = () => ({ addListener() {}, removeListener() {}, hasListener: () => false, hasListeners: () => false })
    const wrapped = function (this: unknown, ...args: unknown[]) {
      // Not known yet (a worker's first moments): closed, rather than open to a tab it may not reach.
      if (!walled(args[0]) && !unknown(args[0])) return original.apply(this, args)
      warn(`connect to tab ${args[0]} refused`)
      const closed = { ...event(), addListener: (f: Fn) => setTimeout(f) }
      const name = isObject(args[1]) ? args[1].name : ''
      return {
        name,
        onMessage: event(),
        onDisconnect: closed,
        postMessage() {
          throw new Error(REFUSAL)
        },
        disconnect() {}
      }
    }
    done.add(wrapped)
    try {
      Object.defineProperty(api, 'connect', { configurable: true, enumerable: true, writable: true, value: wrapped })
    } catch (e) {
      warn(`cannot guard connect: ${e}`)
    }
  }

  /** How an event is walled: the tabs it is about (one walled drops it), what is done with a dropped one, a rewrite. */
  interface EventWall {
    /** The tabs that drop the event when walled. */
    drops?: (args: unknown[]) => unknown[]
    /** The tabs whose answer it waits for (a worker before main answered): `drops`' by default. */
    about?: (args: unknown[]) => unknown[]
    dropped?: (args: unknown[]) => void
    /** Its arguments with walled tabs stripped; null drops it. */
    rewrite?: (args: unknown[]) => unknown[] | null
    /** onMessage: true keeps the reply open while it waits. */
    keepsChannel?: boolean
  }

  /** Wraps an event's listeners as `wall` says. Until main answered about its tabs, a listener's call waits for it. */
  const wrapEvent = (event: unknown, wall: EventWall) => {
    if (!isObject(event) || typeof event.addListener !== 'function' || done.has(event)) return
    done.add(event)
    const drops = wall.drops ?? (() => [])
    const about = wall.about ?? drops
    const add = (event.addListener as Fn).bind(event)
    const remove = typeof event.removeListener === 'function' ? (event.removeListener as Fn).bind(event) : null
    const has = typeof event.hasListener === 'function' ? (event.hasListener as Fn).bind(event) : null
    const wrappers = new WeakMap<object, Fn>()
    const deliver = (listener: Fn, self: unknown, args: unknown[]): unknown => {
      if (drops(args).some(walled)) {
        wall.dropped?.(args)
        return undefined
      }
      const next = wall.rewrite ? wall.rewrite(args) : args
      return next ? listener.apply(self, next) : undefined
    }
    const wrap = (listener: Fn) => {
      let w = wrappers.get(listener)
      if (!w) {
        w = function (this: unknown, ...args: unknown[]) {
          if (about(args).some(unknown)) {
            void bridge.known().then(() => deliver(listener, this, args))
            return wall.keepsChannel ? true : undefined
          }
          return deliver(listener, this, args)
        }
        wrappers.set(listener, w)
      }
      return w
    }
    try {
      Object.defineProperty(event, 'addListener', { configurable: true, value: (f: Fn, ...rest: unknown[]) => add(typeof f === 'function' ? wrap(f) : f, ...rest) })
      if (remove) Object.defineProperty(event, 'removeListener', { configurable: true, value: (f: Fn) => remove(typeof f === 'function' ? wrap(f) : f) })
      if (has) Object.defineProperty(event, 'hasListener', { configurable: true, value: (f: Fn) => has(typeof f === 'function' ? wrap(f) : f) })
    } catch (e) {
      warn(`cannot wrap an event: ${e}`)
    }
  }

  const WEB_NAVIGATION_EVENTS = ['onBeforeNavigate', 'onCommitted', 'onDOMContentLoaded', 'onCompleted', 'onErrorOccurred', 'onCreatedNavigationTarget', 'onReferenceFragmentUpdated', 'onTabReplaced', 'onHistoryStateUpdated']
  const WEB_REQUEST_EVENTS = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred', 'onActionIgnored']
  const senderTab = (sender: unknown) => (isObject(sender) && isObject(sender.tab) ? sender.tab.id : undefined)
  const detailsTabs = (args: unknown[]) => {
    const d = args[0]
    return isObject(d) ? [d.tabId, d.sourceTabId, d.replacedTabId] : []
  }

  const apply = (c: unknown) => {
    if (!isObject(c)) return
    const { runtime, tabs, scripting, webNavigation, webRequest, windows, pageCapture, tabCapture, contextMenus, action, commands } = c as Record<string, Api | undefined>
    const dbg = c.debugger as Api | undefined
    const ownQuery = isObject(tabs) && typeof tabs.query === 'function' ? (originals.get(tabs.query) ?? (tabs.query as Fn)) : undefined
    const query = ownQuery && ((info: unknown) => ownQuery.call(tabs, info))
    // Messages and ports from walled tabs never arrive.
    for (const name of ['onMessage', 'onMessageExternal'])
      wrapEvent(runtime?.[name], { drops: (a) => [senderTab(a[1])], dropped: (a) => warn(`message from tab ${senderTab(a[1])} dropped`), keepsChannel: true })
    for (const name of ['onConnect', 'onConnectExternal'])
      wrapEvent(runtime?.[name], {
        drops: (a) => [isObject(a[0]) ? senderTab(a[0].sender) : undefined],
        dropped: (a) => {
          const port = a[0] as Api | undefined
          warn(`port from tab ${port ? senderTab(port.sender) : '?'} closed`)
          try {
            ;(port?.disconnect as Fn | undefined)?.()
          } catch {
            /* already closed */
          }
        }
      })
    // Calls on walled tabs are refused; what names them is stripped.
    for (const name of ['sendMessage', 'executeScript', 'insertCSS', 'removeCSS', 'update', 'reload', 'goBack', 'goForward', 'setZoomSettings', 'getZoom', 'getZoomSettings', 'detectLanguage', 'discard', 'duplicate', 'toggleReaderMode'])
      guard(tabs, name, tabArg, name === 'update' || name === 'duplicate' ? strip : null, query)
    // setZoom(tabId?, zoomFactor): a lone number is the zoom.
    guard(tabs, 'setZoom', (a) => (a.length > 1 && typeof a[0] === 'number' ? [a[0]] : 'active'), null, query)
    for (const name of ['remove', 'move', 'group', 'ungroup']) guard(tabs, name, name === 'group' ? (a) => (isObject(a[0]) ? tabIdsArg([a[0].tabIds]) : []) : tabIdsArg, name === 'move' ? strip : null, query)
    guard(tabs, 'captureVisibleTab', (a) => (typeof a[0] === 'number' ? { window: a[0] } : 'active'), null, query)
    guardConnect(tabs)
    for (const name of ['get', 'getCurrent', 'getAllInWindow', 'create', 'highlight', 'getSelected']) guard(tabs, name, null, strip)
    guard(tabs, 'query', null, (result, args) => {
      const info = args[0]
      const filters = isObject(info) && (info.url !== undefined || info.title !== undefined)
      const list = Array.isArray(result) ? result : []
      // A query by address or title would tell a walled tab's by its presence: it is left out.
      return strip(filters ? list.filter((t) => !(isTab(t) && walled(t.id))) : list)
    })
    for (const name of ['get', 'getAll', 'getCurrent', 'getLastFocused', 'create', 'update']) guard(windows, name, null, strip)
    for (const name of ['executeScript', 'insertCSS', 'removeCSS']) guard(scripting, name, target, null, query)
    for (const name of ['attach', 'detach', 'sendCommand']) guard(dbg, name, debuggee, null, query)
    guard(dbg, 'getTargets', null, (result) => (Array.isArray(result) ? result.filter((t) => !(isObject(t) && walled(t.tabId))) : result))
    for (const name of ['getFrame', 'getAllFrames']) guard(webNavigation, name, details, null, query)
    guard(pageCapture, 'saveAsMHTML', details, null, query)
    guard(tabCapture, 'getMediaStreamId', (a) => [isObject(a[0]) ? a[0].targetTabId : undefined], null, query)
    guard(tabCapture, 'capture', () => 'active', null, query)
    // Tab events: walled tabs stripped; an update that said only what is stripped is dropped.
    const tabOf = (v: unknown) => [isTab(v) ? v.id : undefined]
    if (isObject(tabs)) {
      wrapEvent(tabs.onCreated, { about: (a) => tabOf(a[0]), rewrite: (a) => [stripTab(a[0]), ...a.slice(1)] })
      wrapEvent(tabs.onUpdated, {
        about: (a) => [a[0]],
        rewrite: (a) => {
          if (!walled(a[0])) return a
          const change: Api = isObject(a[1]) ? { ...a[1] } : {}
          for (const key of STRIP) delete change[key]
          return Object.keys(change).length ? [a[0], change, stripTab(a[2]), ...a.slice(3)] : null
        }
      })
    }
    if (isObject(windows)) wrapEvent(windows.onCreated, { about: (a) => (isObject(a[0]) && Array.isArray(a[0].tabs) ? a[0].tabs.flatMap(tabOf) : []), rewrite: (a) => [strip(a[0]), ...a.slice(1)] })
    // Navigations and requests of walled tabs: not the extension's to see. A blocking listener's own callback (when it
    // has one) is answered "go on", so a dropped call never holds a request.
    const goOn = (a: unknown[]) => {
      const last = a[a.length - 1]
      if (typeof last === 'function') (last as Fn)({})
    }
    for (const name of WEB_NAVIGATION_EVENTS) wrapEvent(webNavigation?.[name], { drops: detailsTabs })
    for (const name of WEB_REQUEST_EVENTS) wrapEvent(webRequest?.[name], { drops: detailsTabs, dropped: goOn })
    wrapEvent(contextMenus?.onClicked, { drops: (a) => tabOf(a[1]) })
    wrapEvent(action?.onClicked, { drops: (a) => tabOf(a[0]) })
    wrapEvent(commands?.onCommand, { about: (a) => tabOf(a[1]), rewrite: (a) => [a[0], stripTab(a[1]), ...a.slice(2)] })
  }

  const applyAll = () => {
    apply(g.chrome)
    if (g.browser && g.browser !== g.chrome) apply(g.browser)
  }
  applyAll()
  // electron-chrome-extensions puts its own `tabs`, `windows`… on `chrome` and then freezes it. Run before it (its
  // preload registered after this one), the wall wraps those too, just before the freeze; run after, `chrome` is frozen
  // and its objects already the library's.
  const chrome = g.chrome
  if (isObject(chrome) && !Object.isFrozen(chrome)) {
    const freeze = Object.freeze
    const trap = function <T>(o: T): Readonly<T> {
      if ((o as unknown) === chrome) {
        Object.freeze = freeze
        try {
          applyAll()
        } catch (e) {
          warn(`cannot wrap the library's APIs: ${e}`)
        }
      }
      return freeze(o)
    }
    Object.freeze = trap as typeof Object.freeze
  }
}

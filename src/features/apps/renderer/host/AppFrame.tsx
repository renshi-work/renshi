import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { AlertCircleIcon } from 'lucide-react'
import type { NavigationType } from 'react-router'
import { appKey, settingsFor, settingValues, type AppSource, type AppView } from '../../shared'
import { FRAME_CONNECT, type FrameAsked, type FrameGeometry, type FrameLinkState, type FrameState, type FrameText } from '../../shared/frame'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Skeleton } from '@renshi/design/components/skeleton'
import { useAttachableChats } from '@/chat/use-attachable-chats'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { appsClient } from '../client'
import { AskAgentBox } from '../ask/AskAgentBox'
import { closePlace, declare, openPlace, setPlaceShown, setScreen, showShortcuts, updatePlace } from '../commands/store'
import { renshiProjects, renshiSessions } from '../runtime/app-runtime'
import { openAddView, setPageTitle, setViewCount, useChatOnScreen, ViewHistory, viewHistory } from '../views/app-views'
import { AppBar, AppLocationContext } from './AppBar'
import { AppBarUpdate } from './AppBarUpdate'
import type { AppHostProps } from './AppHost'
import { AppUpdateNotice } from './AppUpdateNotice'
import { frameBuildInfo, type FrameBuildInfo } from './frame-builds'
import { AppFrameHost, type AppFrameHostUi, type FrameAsk } from './frame-host'
import { FrameLinkStates, useOpenFrameLink } from './frame-links'
import { FramePlace, pageModality } from './frame-place'
import { useFrameSession } from './frame-session'
import { useAccountInfos } from '../install/use-accounts'
import { MissingCover } from './MissingCover'
import { usePreviewLook } from './preview-look'
import { itemHighlightLook } from '../item-highlight/look'
import { placeStep } from './side-buttons'
import { adopt, pageFrame, takeSpare, type PageFrame } from './spare-frames'

const NO_VIEWS: AppView[] = []

/** Renshi's theme (the `dark` class on its root), followed. */
function useRenshiTheme(): 'dark' | 'light' {
  return useSyncExternalStore(
    (listener) => {
      const observer = new MutationObserver(listener)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      return () => observer.disconnect()
    },
    () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  )
}

/** The text metrics the page's place inherits in Renshi (a pane's or Settings' `text-sm`): the page box takes them too. */
function inheritedText(place: HTMLElement): FrameText {
  const { fontSize, lineHeight, fontWeight, letterSpacing } = getComputedStyle(place)
  return { fontSize, lineHeight, fontWeight, letterSpacing }
}

type Build = FrameBuildInfo

const sameBuild = (a: Build | null, b: Build) =>
  !!a && a.built === b.built && a.name === b.name && a.icon === b.icon && a.updateError === b.updateError && a.error === b.error && a.session === b.session && JSON.stringify(a.fields) === JSON.stringify(b.fields)

interface Mounted {
  place: FramePlace
  frame: PageFrame
  /** Stops listening for the frame's loads (from its first start on). */
  unwatchLoads?: () => void
  /** Stops waiting for its place to leave the document (while an <Activity> hides it). */
  unwatchRemoval?: () => void
}

/**
 * Calls `gone` once `node` leaves the document, and returns what stops waiting. React runs no cleanup when it deletes an
 * <Activity> that is already hidden: the removal of one of the node's ancestors is all there is to see.
 */
function whenRemoved(node: Node, gone: () => void): () => void {
  const observer = new MutationObserver(() => {
    if (node.isConnected) return
    observer.disconnect()
    gone()
  })
  for (let at = node.parentNode; at; at = at.parentNode) observer.observe(at, { childList: true })
  return () => observer.disconnect()
}

/** Connects the page's frame on `port` (`connect` already posted) and starts it: its first render needs nothing else. */
function startFrame(shown: Mounted, port: MessagePort, start: { source: AppSource; ui: AppFrameHostUi; sessionId?: string; build: Build; history: ViewHistory; embedded: boolean; within?: string; state: Omit<FrameState, 'hidden'> }) {
  const host = new AppFrameHost(start.source, port, start.ui, start.sessionId)
  shown.place.host = host
  // A spare made under the other theme: an iframe whose color-scheme differs from its page's paints an opaque
  // backdrop, which covers Renshi's window once the frame is lifted over it.
  shown.frame.element.style.colorScheme = start.state.theme
  const geometry: FrameGeometry = shown.place.sync(true) ?? { page: [0, 0, 0, 0], size: [window.innerWidth, window.innerHeight], clip: null }
  host.start({
    build: { build: start.build.built, uses: start.build.uses, history: start.history.initial() },
    state: { ...start.state, hidden: !shown.place.visible },
    embedded: start.embedded,
    ...(start.within !== undefined && { within: start.within }),
    geometry,
    pointer: document.documentElement.hasAttribute('data-pointer')
  })
  return host
}

/**
 * An app's page in its own `renshi-app://` frame (docs/adr/0007), with the same props and the same look as `AppHost`'s
 * page in Renshi's frame: Renshi's row (`AppBar`) and the view's history stay here, the page runs in the frame, which
 * `FramePlace` keeps on the page's place (G1), lifts over the window for its overlays and relays keys, focus and drags for.
 * The frame is a spare booted ahead when there is one: prepared (connected, its code loaded), it starts at once, and
 * main's build, asked again meanwhile, replaces its code only if it changed. Its ops run as this app (`AppFrameHost`).
 */
export function AppFrame({ source, version, onCount, path = '/', slot, bar = {}, onPath, onLeave, within, webUrl, onMissing, inScroller = false, sessionId, project, result }: AppHostProps) {
  const key = appKey(source)
  const sourceKey = JSON.stringify(source)
  const builtIn = source.kind === 'artifact' ? source.sessionId : undefined
  const inSession = builtIn ?? sessionId
  const embedded = !!onLeave
  const row = embedded ? { hidden: true } : bar
  const [own] = useState(() => new ViewHistory(path))
  const history = slot ? viewHistory(slot, path) : own
  const moves = useSyncExternalStore(history.subscribe, history.snapshot)
  const [build, setBuild] = useState<Build | null>(null)
  const [rendered, setRendered] = useState(false)
  const [started, setStarted] = useState(false)
  /** The page says its item cannot be opened: Renshi's own words cover it. */
  const [missing, setMissing] = useState(false)
  const [popup, setPopup] = useState(false)
  // While the page's dialog, menu or popover is open, a session browser steps aside as for Renshi's own.
  useOverlayHold(popup)
  const [links, setLinks] = useState<string[]>([])
  /** SDK 1.6's Ask agent, open over the page's place (B): the page's ask, answered when the box closes. */
  const [asking, setAsking] = useState<{ ask: FrameAsk; done: (asked: FrameAsked | null) => void } | null>(null)
  const opener = useOpenFrameLink()
  const placeRef = useRef<HTMLDivElement>(null)
  const mount = useRef<Mounted | null>(null)
  const host = () => mount.current?.place.host ?? null
  /** This place in the window's command store (`commands/store.ts`): an embedded page has none, it leaves the keyboard alone. */
  const placeId = useId()

  // ---- what the page reads of Renshi (FrameState), pushed when it changes
  const sessions = useSyncExternalStore(renshiSessions.subscribe, renshiSessions.get)
  const projects = useSyncExternalStore(renshiProjects.subscribe, renshiProjects.get)
  const settings = useSettings()
  const views = (source.kind === 'installation' && settings.apps.find((a) => a.id === source.installationId)?.views) || NO_VIEWS
  const onScreenChat = useChatOnScreen()
  const chats = useAttachableChats(onScreenChat)
  const chatOnScreen = onScreenChat !== null
  const renshiTheme = useRenshiTheme()
  // check_app's picture of a preview: its own width and theme for a moment.
  const look = usePreviewLook(key)
  const theme = look?.theme ?? renshiTheme
  const currentProject = builtIn ? sessions.find((s) => s.id === builtIn)?.project : undefined
  const session = useFrameSession(inSession, settings)
  const [text, setText] = useState<FrameText>()
  useLayoutEffect(() => setText(inheritedText(placeRef.current!)), [])
  /** The app's settings as a build declares them, here. */
  const settingsOf = (of: Build | null) => settingsFor(of?.fields, settingValues(settings, source), project ?? currentProject)
  const accounts = useAccountInfos(source, build?.built)
  const state: Omit<FrameState, 'hidden'> = {
    sessions,
    projects,
    views,
    chats,
    chatOnScreen,
    currentProject,
    settings: settingsOf(build),
    theme,
    text,
    session: build?.session ? session : undefined,
    opaque: theme !== renshiTheme,
    // SDK 1.6: the installation's accounts (`useAccounts`), never a secret.
    accounts,
    // SDK 1.6, a page in a chat (`useChatWorking`).
    ...(result && { chatWorking: result.working }),
    // The item highlight (Settings → Appearance), never in check_app's picture.
    highlight: look ? undefined : itemHighlightLook(settings, theme === 'dark')
  }
  const pushed = useRef<Record<string, string>>({})

  // The latest props and helpers, for the page's ops (they arrive any time).
  const latest = useRef({ onCount, onPath, onLeave, onMissing, slot, opener, state, settingsOf, build, session, result })
  useLayoutEffect(() => {
    latest.current = { onCount, onPath, onLeave, onMissing, slot, opener, state, settingsOf, build, session, result }
  })
  /** The page's start: what it reads of Renshi now, remembered as pushed. */
  const startState = (place: HTMLElement, build: Build) => {
    const { state, settingsOf, session } = latest.current
    const now = { ...state, settings: settingsOf(build), text: inheritedText(place), session: build.session ? session : undefined }
    pushed.current = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, JSON.stringify(v)]))
    return now
  }
  const sent = useRef<string>(undefined)

  const ui = useMemo<AppFrameHostUi>(
    () => ({
      onRendered: () => setRendered(true),
      onMissing: setMissing,
      onLocation: (at, type, to) => {
        history.visit(at, type as NavigationType, to)
        latest.current.onPath?.(to)
      },
      onLeave: (to) => latest.current.onLeave?.(to),
      onCount: (count) => {
        const { onCount: own, slot: view } = latest.current
        if (own) own(count)
        else if (view) setViewCount(view, count)
      },
      onTitle: (title) => {
        latest.current.result?.onTitle?.(title)
        updatePlace(placeId, { title })
        if (latest.current.slot) setPageTitle(latest.current.slot, title)
      },
      onCommands: (groups) => declare(placeId, groups),
      // B: what the page shows, for the chat's suggestion and `current_app_page`; Ask agent on its user's press.
      onScreen: (context) => setScreen(placeId, context),
      onAsk: (ask) =>
        new Promise<FrameAsked | null>((done) =>
          setAsking((before) => {
            before?.done(null)
            return { ask, done }
          })
        ),
      // Only on the user's key: a page cannot open Renshi's sheet of its own accord.
      onShortcuts: () => mount.current?.place.userKeyed() && showShortcuts(placeId),
      onAddView: (draft) => latest.current.slot && openAddView(latest.current.slot, draft),
      windowRect: (rect) => mount.current?.place.windowRect(rect),
      grantFocus: () => mount.current?.place.grantFocus() ?? false,
      userActed: () => mount.current?.place.userActed() ?? false,
      focused: () => mount.current?.place.focused() ?? false,
      onOverlay: (overlay) => mount.current?.place.setOverlay(overlay),
      onHeight: (height) => {
        mount.current?.place.setHeight(height)
        latest.current.result?.onHeight?.(height)
      },
      // SDK 1.6: the own tool's call a page in a chat shows.
      result: () => latest.current.result,
      onKey: (pressed) => mount.current?.place.key(pressed),
      onHistory: (action) => mount.current?.place.history(action),
      onModality: pageModality,
      onStep: (step) => history.canGo(step) && host()?.navigate(step),
      onDrag: (drag) => mount.current?.place.drag(drag),
      onDragIn: (effect) => {
        if (mount.current) mount.current.place.inEffect = effect
      },
      onLink: (href, watch) => setLinks((before) => (watch ? (before.includes(href) ? before : [...before, href]) : before.filter((h) => h !== href))),
      onOpenLink: (href) => {
        if (mount.current) latest.current.opener.open(href)
      },
      // Only an app with `"session": true`, in a session's tab.
      onOpenVariables: (names, environment) => {
        const { build: made, session: shown, opener: open } = latest.current
        if (made?.session && shown) open.openVariables(names, environment, shown)
      },
      onOpenEnvironments: () => {
        const { build: made, session: shown, opener: open } = latest.current
        if (made?.session && shown) open.openEnvironments()
      }
    }),
    [history, placeId]
  )

  /**
   * Starts the page connected on `port`, on `build`, and from then on connects it again each time its document loads
   * anew (`reconnect`). Watched only now: a listener added while `load` is dispatched misses it, so the load this start
   * waited for never counts as a reload.
   */
  const start = (shown: Mounted, port: MessagePort, build: Build) => {
    sent.current = build.built
    startFrame(shown, port, { source: JSON.parse(sourceKey) as AppSource, ui, sessionId: inSession, build, history, embedded, ...(embedded && within !== undefined && { within }), state: startState(shown.place.place, build) })
    setStarted(true)
    if (shown.unwatchLoads) return
    const { element } = shown.frame
    const reloaded = () => mount.current === shown && reconnectNow.current(shown)
    element.addEventListener('load', reloaded)
    shown.unwatchLoads = () => element.removeEventListener('load', reloaded)
  }

  /** Connects the frame's page once `loaded` and starts it on the latest build (a newer one may have come meanwhile). */
  const connect = async (shown: Mounted, loaded: Promise<void>, live = () => true) => {
    const origin = await shown.frame.origin
    await loaded
    const build = latest.current.build
    const target = shown.frame.element.contentWindow
    if (!live() || mount.current !== shown || shown.place.host || !build || build.error || !target) return
    const channel = new MessageChannel()
    target.postMessage({ type: FRAME_CONNECT }, origin, [channel.port2])
    start(shown, channel.port1, build)
  }

  /**
   * The frame's document loaded again after it started (moved in the document, or reloaded): the page that ran is gone
   * and the new one waits for a port. Connected and started again, on its build, at the page it was on.
   */
  const reconnect = (shown: Mounted) => {
    shown.place.host?.dispose()
    shown.place.host = null
    // Its overlays, watched links, missing item and commands went with the page.
    shown.place.setOverlay(null)
    setLinks([])
    setMissing(false)
    declare(placeId, [])
    setScreen(placeId, null)
    setAsking((before) => (before?.done(null), null))
    const ready = latest.current.build
    if (!ready || ready.error) return
    connect(shown, Promise.resolve()).catch((err: unknown) => mount.current === shown && setBuild({ built: ready.built, error: errorMessage(err), uses: [] }))
  }
  // The listener outlives the render that added it: it calls this render's.
  const reconnectNow = useRef(reconnect)
  useLayoutEffect(() => {
    reconnectNow.current = reconnect
  })

  // ---- the frame in its place: a spare moved in, else a new one. Kept while an <Activity> hides it.
  useLayoutEffect(() => {
    const place = placeRef.current!
    if (!mount.current) {
      const app = JSON.parse(sourceKey) as AppSource
      const frame = adopt(takeSpare(app, version) ?? pageFrame(app), place)
      mount.current = { frame, place: new FramePlace(place, frame.element, inScroller, setPopup) }
      // A page in a chat hears none of Renshi's keys: they are the chat's (and its question cards').
      mount.current.place.keysOff = !!result
      mount.current.place.sync(true)
      // A prepared spare starts now, on the build it loaded: the page shows in the next frames.
      const ready = frame.prepared
      if (ready) {
        frame.element.title = ready.build.name ?? ''
        start(mount.current, ready.port, ready.build)
        setBuild(ready.build)
      }
    } else {
      mount.current.unwatchRemoval?.()
      mount.current.unwatchRemoval = undefined
      mount.current.place.show()
      mount.current.place.host?.push({ hidden: false })
    }
    const shown = mount.current
    return () => {
      shown.place.hide()
      shown.place.host?.push({ hidden: true })
      const gone = () => {
        shown.unwatchLoads?.()
        shown.place.dispose()
        if (mount.current === shown) mount.current = null
      }
      // Unmounted, the place is out of the document already: the frame goes with it. Hidden by an <Activity>, it stays
      // there until shown again or deleted while still hidden (a view dropped from those kept), which no cleanup tells.
      setTimeout(() => {
        if (!place.isConnected) gone()
        else if (!shown.place.visible && !shown.unwatchRemoval) shown.unwatchRemoval = whenRemoved(place, gone)
      })
    }
    // One frame per app (AppHost keys AppFrame by it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => mount.current?.place.setWidth(look?.width), [look?.width])
  // ---- the place in the command store while it shows (hidden by an <Activity>, it is not "the page")
  useEffect(() => {
    if (embedded) return
    const app = JSON.parse(sourceKey) as AppSource
    openPlace(
      placeId,
      { installation: app.kind === 'installation' ? app.installationId : undefined, sessionId: inSession, name: latest.current.build?.name ?? '', icon: latest.current.build?.icon },
      {
        screenItem: () => host()?.screenItem() ?? Promise.resolve(null),
        onScreen: () => mount.current?.place.onScreen() ?? false,
        keyboardAt: () => mount.current?.place.focusedAt ?? -Infinity,
        focused: () => mount.current?.place.focused() ?? false,
        // The page's own run may focus a field in it: a cross-origin frame may only while it has the keyboard.
        run: (id, group) => {
          mount.current?.place.takeKeyboard()
          host()?.command(id, group)
        }
      }
    )
    // B: shown or not (the workspace hidden, another pill on top), for what the chat suggests.
    const observer = new IntersectionObserver(([entry]) => setPlaceShown(placeId, entry.isIntersecting))
    observer.observe(placeRef.current!)
    return () => {
      observer.disconnect()
      closePlace(placeId)
    }
  }, [embedded, sourceKey, placeId, inSession])
  // An embedded page has no place in the store: what it said it shows leaves with it all the same.
  useEffect(() => () => setScreen(placeId, null), [placeId])
  useEffect(() => {
    if (build && !build.error) updatePlace(placeId, { name: build.name ?? '', icon: build.icon })
  }, [build, placeId])

  // ---- the build (main keeps it: the frame's app.js is the one the window got). Asked also for a prepared spare:
  // the same code keeps its address (frame-builds.ts), so the running page goes on; changed code replaces it.
  const asked = useRef<string>(undefined)
  useEffect(() => {
    const at = `${key}@${version}`
    // Shown again after an <Activity> hid it: the build it runs stays.
    if (asked.current === at) return
    let live = true
    const got = (next: Build) => {
      // check_app's report: the page never ran.
      if (next.error) appsClient.report(key, { at: Date.now(), settled: true, errors: [next.error], requests: [] })
      setBuild((before) => (sameBuild(before, next) ? before : next))
    }
    appsClient.build(JSON.parse(sourceKey) as AppSource).then(
      (made) => {
        if (!live) return
        asked.current = at
        got(frameBuildInfo(key, version, made))
      },
      (err: unknown) => {
        if (!live) return
        asked.current = at
        got({ built: at, error: errorMessage(err), uses: [] })
      }
    )
    return () => {
      live = false
    }
  }, [key, version, sourceKey])

  // ---- connect the frame once it is loaded and the build is there; a later build goes to the running page
  useEffect(() => {
    const shown = mount.current
    if (!build || build.error || !shown) return
    shown.frame.element.title = build.name ?? ''
    const running = shown.place.host
    if (running) {
      if (sent.current !== build.built) running.build({ build: build.built, uses: build.uses, history: history.initial() })
      sent.current = build.built
      return
    }
    let live = true
    connect(shown, shown.frame.loaded, () => live).catch((err: unknown) => live && setBuild({ built: build.built, error: errorMessage(err), uses: [] }))
    return () => {
      live = false
    }
    // `connect` reads the latest build and start; these say when to connect again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build, history, sourceKey, inSession, embedded, ui])

  // Renshi's state as it changes (each field only when it did).
  useEffect(() => {
    const running = host()
    if (!started || !running) return
    const changed: Partial<FrameState> = {}
    for (const [name, value] of Object.entries(state) as [keyof typeof state, unknown][]) {
      const json = JSON.stringify(value)
      if (pushed.current[name] === json) continue
      pushed.current[name] = json
      ;(changed as Record<string, unknown>)[name] = value
    }
    if (changed.theme && mount.current) mount.current.frame.element.style.colorScheme = changed.theme
    if (Object.keys(changed).length) running.push(changed)
  })

  // SDK 1.6: the call a page in a chat shows, down as it changes (its data came, it failed).
  const callJson = result && JSON.stringify(result.call)
  const sentCall = useRef<string>(undefined)
  useEffect(() => {
    const running = host()
    if (!started || !running || !callJson || sentCall.current === callJson) return
    sentCall.current = callJson
    const call = latest.current.result?.call
    if (call) running.post({ type: 'toolCall', call })
  }, [started, callJson])

  // Once as it mounts (its slot may still say what the last frame found), then each change: an effect an <Activity> runs
  // again says nothing new.
  const toldMissing = useRef<boolean>(undefined)
  useEffect(() => {
    if (toldMissing.current === missing) return
    toldMissing.current = missing
    latest.current.onMissing?.(missing)
  }, [missing])

  // Renshi's row moves the page's router; embedded, the place chooses the page.
  useEffect(() => {
    if (!started) return
    return history.attach((to) => host()?.navigate(to))
  }, [started, history])
  useEffect(() => {
    if (embedded && started && history.snapshot().path !== path) host()?.navigate(path, true)
  }, [embedded, started, path, history])

  const send = useCallback((href: string, linkState: FrameLinkState | null) => host()?.post({ type: 'link', href, state: linkState }), [])
  const here = useMemo(() => ({ path: moves.path, go: (delta: number) => host()?.navigate(delta) }), [moves.path])
  const home = row.home ?? path
  /** The mouse's Back / Forward over Renshi's row, not its portals (over the page, the frame tells it: `onStep`). */
  const sideButton = (e: MouseEvent) => {
    const step = placeStep(e)
    if (step === null) return
    e.preventDefault()
    if (e.type === 'mouseup' && history.canGo(step)) host()?.navigate(step)
  }
  const failed = build?.error !== undefined

  return (
    // The page's place under Renshi's row, as AppHost's: the whole pane, clipped.
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip" onMouseDown={sideButton} onMouseUp={sideButton} onAuxClick={sideButton}>
      <AppLocationContext.Provider value={here}>
        {!row.hidden && !failed && (
          <AppBar
            // Laid out from the start (the page's place doesn't move when it shows), seen with the page.
            className={cn(!rendered && 'invisible')}
            icon={build?.icon}
            appName={build?.name ?? ''}
            title={row.title || build?.name || ''}
            subtitle={row.subtitle}
            atHome={history.shows(home)}
            onHome={() => history.goTo(home)}
            canBack={moves.back}
            canForward={moves.forward}
            onReload={() => host()?.reload()}
            actions={
              <>
                {row.actions}
                {source.kind === 'installation' && <AppBarUpdate installationId={source.installationId} />}
              </>
            }
            menu={row.menu}
            leading={row.leading}
            trailing={row.trailing}
            chrome={row.chrome}
            named={row.named}
          />
        )}
        {build?.updateError && !row.hidden && source.kind === 'installation' && (
          <div className={cn(!rendered && 'invisible')}>
            <AppUpdateNotice installationId={source.installationId} error={build.updateError} />
          </div>
        )}
      </AppLocationContext.Provider>
      <div className={cn('relative flex min-w-0 flex-col', inScroller ? cn('shrink-0', missing && 'min-h-72') : 'min-h-0 flex-1', failed && 'hidden')}>
        {/*
          P: the iframe goes here (FramePlace), pulled out to the window's size, the page box back on P. Under the cover it
          keeps its size but is not seen: no press, focus or overlay of the page reaches the user.
        */}
        <div ref={placeRef} data-app-frame="" className={cn('relative min-w-0 overflow-clip', inScroller ? cn('shrink-0', !rendered && 'min-h-44') : 'min-h-0 flex-1', missing && 'invisible')} />
        {missing && <MissingCover appName={build?.name} webUrl={webUrl} onRetry={() => host()?.reload()} />}
        {asking && (
          <AskAgentBox
            ask={asking.ask}
            appName={build?.name ?? ''}
            icon={build?.icon}
            chats={chats}
            sessionId={inSession}
            onDone={(asked) => {
              asking.done(asked)
              setAsking(null)
            }}
          />
        )}
      </div>
      {!rendered && !failed && (
        <div className="absolute inset-0 flex flex-col gap-3 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}
      {failed && (
        <div className="p-4">
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertTitle>{build.name ? `“${build.name}” does not run` : 'This app does not run'}</AlertTitle>
            <AlertDescription>
            <p className="font-mono text-xs whitespace-pre-wrap">{build.error}</p>
          </AlertDescription>
          </Alert>
        </div>
      )}
      <FrameLinkStates hrefs={links} send={send} />
      {opener.dialog}
    </div>
  )
}

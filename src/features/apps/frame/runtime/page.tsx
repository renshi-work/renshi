import { Activity, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createMemoryRouter, createPath, isRouteErrorResponse, Outlet, RouterProvider, useBlocker, useLocation, useNavigationType, useRevalidator, useRouteError, type RouteObject } from 'react-router'
import { AlertCircleIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import type { FrameBuild, FrameHighlight, FrameStart } from '../../shared/frame'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import type { PageCommands } from '../commands'
import type { PageBox } from '../page-box'
import type { FramePort } from '../port'
import { AppRuntime } from './app-runtime'
import { hostRequire, loadBuild, loadedBuild, type BuildCode } from './build-code'
import { EmbeddedContext, leavesEmbedded } from './embedded'
import { frameLink } from './frame-link'
import { isMissingItem, MissingItem } from './missing'
import { appRoutes } from './modules'

interface PageContext {
  port: FramePort
  runtime: AppRuntime
  embedded: boolean
  /** Embedded: the subtree the page moves in, in place (`FrameStart.within`). */
  within?: string
  missing: MissingItem
}

const PageContext = createContext<PageContext | null>(null)
/** Opens the page again, where it is: what Reload does. */
const RemountContext = createContext<() => void>(() => undefined)

const PAGE_BOX: CSSProperties = {
  top: 'var(--renshi-page-top, 0px)',
  right: 'var(--renshi-page-right, 0px)',
  bottom: 'var(--renshi-page-bottom, 0px)',
  left: 'var(--renshi-page-left, 0px)',
  clipPath: 'var(--renshi-page-clip, none)'
}

type View = { routes?: RouteObject[]; Toaster?: ComponentType<{ theme?: 'dark' | 'light' }>; error?: string; built: string; code?: BuildCode }

/** The page of a build whose code is loaded: its routes made with this page's `@renshi/app`, or why it does not run. */
function viewOf(code: BuildCode, runtime: AppRuntime): View {
  runtime.reset(code.build)
  try {
    return { routes: appRoutes(code.bundle, hostRequire(code.host, runtime.module())), Toaster: code.host.kit.Toaster, built: code.build, code }
  } catch (err) {
    return failed(err, code.build, runtime, code)
  }
}

function failed(err: unknown, built: string, runtime: AppRuntime, code?: BuildCode): View {
  runtime.error(errorMessage(err))
  runtime.didRender()
  return { error: errorMessage(err), built, code }
}

/**
 * An app's page in its own frame: the same runtime as in Renshi's window (`@renshi/app` over `frameLink`, the kit, a memory
 * router), without Renshi's row, which stays in the parent (renderer/host/frame-host.ts drives it). The parent's `start`
 * gives everything the first render reads; the router reports each page (`location`), the parent moves it
 * (`navigate`, `reload`); an embedded page hands links elsewhere to Renshi (`leave`).
 */
export function FramePage({ port, start, box, commands }: { port: FramePort; start: FrameStart; box?: PageBox; commands?: PageCommands }) {
  const link = useMemo(() => frameLink(port, start, commands), [port, start, commands])
  const runtime = useMemo(() => new AppRuntime(link), [link])
  const state = useSyncExternalStore(link.subscribe, link.current)
  const [build, setBuild] = useState<FrameBuild>(start)
  // A spare's code is loaded already (`prepare`): the first render is the page's.
  const [view, setView] = useState<View | null>(() => {
    const code = loadedBuild(start.build, start.uses)
    return code ? viewOf(code, runtime) : null
  })
  useEffect(() => port.on('build', (next) => setBuild(next)), [port])
  useTheme(state.theme)
  useItemHighlight(state.highlight)
  const missing = useMemo(() => new MissingItem((now) => port.tell('missing', { missing: now }), () => link.current().hidden), [port, link])
  // Heard hidden too (out of the <Activity>): shown again, the page asks for what the agent changed meanwhile.
  useEffect(() => port.on('refresh', () => runtime.refresh()), [port, runtime])

  const shown = view?.built
  useEffect(() => {
    if (shown === build.build) return
    let live = true
    loadBuild(build.build, build.uses).then(
      (code) => live && setView(viewOf(code, runtime)),
      (err: unknown) => live && setView(failed(err, build.build, runtime))
    )
    return () => {
      live = false
    }
  }, [build, runtime, shown])
  // A build's CSS stays until the next one shows.
  useEffect(() => () => view?.code?.unlink(), [view?.code])

  const router = useMemo(
    () =>
      view?.routes
        ? createMemoryRouter(
            [
              {
                element: <FrameRoute />,
                // A path no route matches, or a frame that fails.
                errorElement: <FrameRoute failed />,
                children: [{ errorElement: <RouteError />, children: view.routes }]
              }
            ],
            build.history
          )
        : null,
    // A new build starts at the history the parent sends with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view]
  )
  useEffect(() => {
    if (!router) return
    const off = port.on('navigate', ({ to, replace }) => void (typeof to === 'number' ? router.navigate(to) : router.navigate(to, { replace })))
    return () => {
      off()
      router.dispose()
    }
  }, [port, router])

  if (!view) return null
  const context: PageContext = { port, runtime, embedded: start.embedded, within: start.within, missing }
  return (
    <Activity mode={state.hidden ? 'hidden' : 'visible'}>
      <Live runtime={runtime} />
      <Shown port={port} missing={missing} />
      {/* The page box (B): on the place Renshi keeps for it (page-box.ts writes the insets). */}
      <div
        ref={(el) => {
          runtime.attach(el)
          box?.observe(el)
        }}
        className={cn('fixed flex min-h-0 min-w-0 flex-col overflow-clip', state.opaque && 'bg-background text-foreground')}
        // eslint-disable-next-line shadcn/no-inline-styles -- Insets and text styles the window sends, as variables.
        style={state.text ? { ...PAGE_BOX, ...state.text } : PAGE_BOX}
      >
        {view.error || !router ? (
          <Failure message={view.error ?? ''} />
        ) : (
          // Renshi's window wraps every page in its TooltipProvider (main.tsx): the kit's Tooltip needs one here too.
          <TooltipProvider>
            <PageContext.Provider value={context}>
              <EmbeddedContext.Provider value={start.embedded}>
                {/* Keyed: a page that crashed would stay crashed in the build that fixes it. */}
                <RouterProvider key={view.built} router={router} />
              </EmbeddedContext.Provider>
            </PageContext.Provider>
          </TooltipProvider>
        )}
      </div>
      {/* toast() from @renshi/ui shows here (its toasts are overlays: overlays.ts). */}
      {view.Toaster && (
        <div data-renshi-toasts>
          <view.Toaster theme={state.theme} />
        </div>
      )}
    </Activity>
  )
}

/** Hidden by Renshi (an <Activity> there), the page's effects stop as they do in the window: the app hears nothing. */
function Live({ runtime }: { runtime: AppRuntime }) {
  useEffect(() => {
    runtime.start()
    return () => runtime.dispose()
  }, [runtime])
  return null
}

/** The page's first render (the app's, or why it does not run) is in the document: Renshi shows its row over it. */
function Shown({ port, missing }: { port: FramePort; missing: MissingItem }) {
  useLayoutEffect(() => port.tell('rendered', {}), [port])
  useEffect(() => missing.say(), [missing])
  return null
}

/** Renshi's theme: the class its stylesheet reads, and a color scheme matching the window (the frame stays see-through). */
function useTheme(theme: 'dark' | 'light') {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
  }, [theme])
}

/** The item highlight on the root, for the rule in Renshi's stylesheet (globals.css) to draw on `[data-renshi-item]`. */
function useItemHighlight(highlight: FrameHighlight | undefined) {
  const { mode, style, fill, line } = highlight ?? {}
  useLayoutEffect(() => {
    const root = document.documentElement
    const set = (name: string, value: string | undefined) => (value ? root.setAttribute(name, value) : root.removeAttribute(name))
    const setVar = (name: string, value: string | undefined) => (value ? root.style.setProperty(name, value) : root.style.removeProperty(name))
    set('data-renshi-highlight', mode)
    set('data-renshi-highlight-style', mode && style)
    setVar('--renshi-mark', mode && fill)
    setVar('--renshi-mark-line', mode && line)
  }, [mode, style, fill, line])
}

/** The root route: the app's page, reported to Renshi (its row, its history) each time it changes. */
function FrameRoute({ failed = false }: { failed?: boolean }) {
  const { port, runtime, embedded, within, missing } = useContext(PageContext)!
  const location = useLocation()
  const type = useNavigationType()
  const [reloads, setReloads] = useState(0)
  useLayoutEffect(() => {
    port.tell('location', { key: location.key, type, path: `${location.pathname}${location.search}` })
    // Once per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])
  // Each page counts as a render for the report check_app waits on, even one that fetches nothing.
  useEffect(() => {
    runtime.didRender()
  }, [location.key, runtime])
  const { revalidate } = useRevalidator()
  const remount = useCallback(() => {
    if (missing.now) {
      runtime.forget()
      // The 404 may be a loader's.
      void revalidate()
    }
    setReloads((n) => n + 1)
  }, [missing, runtime, revalidate])
  // Reload in Renshi's row, or check_app showing the preview again.
  useEffect(
    () =>
      port.on('reload', () => {
        remount()
        runtime.refresh()
      }),
    [port, runtime, remount]
  )
  const page = useRef<HTMLDivElement>(null)
  return (
    <>
      {embedded && <LeaveEmbedded port={port} within={within} />}
      <div key={reloads} ref={page} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
        {embedded && <StartAtTop key={location.pathname} page={page} />}
        <RemountContext.Provider value={remount}>
          <Rendered runtime={runtime}>{failed ? <RouteError unmatched /> : <Outlet />}</Rendered>
        </RemountContext.Provider>
      </div>
    </>
  )
}

/** Embedded, each page starts at its top: before the page in the tree, so a page scrolling to its comment does so after. */
function StartAtTop({ page }: { page: RefObject<HTMLDivElement | null> }) {
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0)
  }, [page])
  return null
}

/** An embedded page's links to other pages: not followed here, given to Renshi; those within its subtree are followed. */
function LeaveEmbedded({ port, within }: { port: FramePort; within?: string }) {
  const blocker = useBlocker(useMemo(() => leavesEmbedded(within), [within]))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    const path = createPath(blocker.location)
    blocker.reset()
    port.tell('leave', { path })
  }, [blocker, port])
  return null
}

/** A page that throws, or no page at that path (`unmatched`): the error instead of the page. */
function RouteError({ unmatched = false }: { unmatched?: boolean }) {
  const error = useRouteError()
  if (!unmatched && isMissingItem(error)) return <ItemMissing />
  return <PageError error={error} unmatched={unmatched} />
}

/**
 * The page says its item does not exist or is out of reach. Nothing shows here: Renshi covers the page's place with its
 * own words (renderer/host/MissingCover.tsx). There is nothing to lose, so data the agent changes opens it again.
 */
function ItemMissing() {
  const { runtime, missing } = useContext(PageContext)!
  const remount = useContext(RemountContext)
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    missing.set(true)
    return () => missing.set(false)
  }, [missing])
  useEffect(() => {
    runtime.error(`${pathname} says its item does not exist or is out of reach: it threw a 404 Response. Renshi shows "This item can't be opened" in its place.`)
    runtime.didRender()
  }, [runtime, pathname])
  const refreshes = useSyncExternalStore(runtime.subscribeRefresh, runtime.refreshes)
  const [since] = useState(refreshes)
  useEffect(() => {
    if (refreshes !== since) remount()
  }, [refreshes, since, remount])
  return null
}

function PageError({ error, unmatched }: { error: unknown; unmatched: boolean }) {
  const { runtime } = useContext(PageContext)!
  const location = useLocation()
  const nowhere = unmatched && isRouteErrorResponse(error) && error.status === 404
  const message = nowhere
    ? `No page at ${location.pathname}.`
    : error instanceof Error
      ? `${error.message}${error.stack ? `\n${error.stack.split('\n').slice(1, 6).join('\n')}` : ''}`
      : isRouteErrorResponse(error) || error instanceof Response
        ? `${error.status} ${error.statusText}`.trim()
        : String(error)
  useEffect(() => {
    runtime.error(nowhere ? message : `Render: ${error instanceof Response ? message : errorMessage(error)}`)
    runtime.didRender()
  }, [error, runtime, message, nowhere])
  return (
    <div className="p-4">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>{nowhere ? 'This page does not exist' : 'The app stopped while rendering'}</AlertTitle>
        <AlertDescription>
          <p className="font-mono text-xs whitespace-pre-wrap">{message}</p>
        </AlertDescription>
      </Alert>
    </div>
  )
}

function Failure({ message }: { message: string }) {
  return (
    <div className="p-4">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>This app does not run</AlertTitle>
        <AlertDescription>
          <p className="font-mono text-xs whitespace-pre-wrap">{message}</p>
        </AlertDescription>
      </Alert>
    </div>
  )
}

/** Tells the runtime the app rendered (for its report). */
function Rendered({ runtime, children }: { runtime: AppRuntime; children: ReactNode }) {
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    runtime.didRender()
  })
  return children
}

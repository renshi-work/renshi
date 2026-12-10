import { Activity, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createMemoryRouter, createPath, isRouteErrorResponse, Outlet, RouterProvider, useBlocker, useLocation, useNavigationType, useRouteError, type BlockerFunction, type RouteObject } from 'react-router'
import { AlertCircleIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import type { FrameBuild, FrameStart } from '../../shared/frame'
import { errorMessage } from '@/lib/errors'
import type { PageBox } from '../page-box'
import type { FramePort } from '../port'
import { AppRuntime } from './app-runtime'
import { hostRequire, loadBuild, loadedBuild, type BuildCode } from './build-code'
import { EmbeddedContext } from './embedded'
import { frameLink } from './frame-link'
import { appRoutes } from './modules'

interface PageContext {
  port: FramePort
  runtime: AppRuntime
  embedded: boolean
}

const PageContext = createContext<PageContext | null>(null)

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
export function FramePage({ port, start, box }: { port: FramePort; start: FrameStart; box?: PageBox }) {
  const link = useMemo(() => frameLink(port, start), [port, start])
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
  const context: PageContext = { port, runtime, embedded: start.embedded }
  return (
    <Activity mode={state.hidden ? 'hidden' : 'visible'}>
      <Live runtime={runtime} />
      <Shown port={port} />
      {/* The page box (B): on the place Renshi keeps for it (page-box.ts writes the insets). */}
      <div
        ref={(el) => {
          runtime.attach(el)
          box?.observe(el)
        }}
        className="fixed flex min-h-0 min-w-0 flex-col overflow-clip"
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
function Shown({ port }: { port: FramePort }) {
  useLayoutEffect(() => port.tell('rendered', {}), [port])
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

/** The root route: the app's page, reported to Renshi (its row, its history) each time it changes. */
function FrameRoute({ failed = false }: { failed?: boolean }) {
  const { port, runtime, embedded } = useContext(PageContext)!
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
  // Reload in Renshi's row, or check_app showing the preview again.
  useEffect(
    () =>
      port.on('reload', () => {
        setReloads((n) => n + 1)
        runtime.refresh()
      }),
    [port, runtime]
  )
  const page = useRef<HTMLDivElement>(null)
  return (
    <>
      {embedded && <LeaveEmbedded port={port} />}
      <div key={reloads} ref={page} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
        {embedded && <StartAtTop key={location.pathname} page={page} />}
        <Rendered runtime={runtime}>{failed ? <RouteError /> : <Outlet />}</Rendered>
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

const leaves: BlockerFunction = ({ currentLocation, nextLocation, historyAction }) => historyAction === 'PUSH' && nextLocation.pathname !== currentLocation.pathname

/** An embedded page's links to other pages: not followed here, given to Renshi. Renshi's own moves replace, and pass. */
function LeaveEmbedded({ port }: { port: FramePort }) {
  const blocker = useBlocker(leaves)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    const path = createPath(blocker.location)
    blocker.reset()
    port.tell('leave', { path })
  }, [blocker, port])
  return null
}

/** A page that throws, or no page at that path: the error instead of the page. */
function RouteError() {
  const { runtime } = useContext(PageContext)!
  const error = useRouteError()
  const location = useLocation()
  const missing = isRouteErrorResponse(error) && error.status === 404
  const message = missing
    ? `No page at ${location.pathname}.`
    : error instanceof Error
      ? `${error.message}${error.stack ? `\n${error.stack.split('\n').slice(1, 6).join('\n')}` : ''}`
      : isRouteErrorResponse(error)
        ? `${error.status} ${error.statusText}`
        : String(error)
  useEffect(() => {
    runtime.error(missing ? message : `Render: ${errorMessage(error)}`)
    runtime.didRender()
  }, [error, runtime, message, missing])
  return (
    <div className="p-4">
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>{missing ? 'This page does not exist' : 'The app stopped while rendering'}</AlertTitle>
        <AlertDescription className="font-mono text-xs whitespace-pre-wrap">{message}</AlertDescription>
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
        <AlertDescription className="font-mono text-xs whitespace-pre-wrap">{message}</AlertDescription>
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

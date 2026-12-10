import { useEffect } from 'react'
import { appKey, type AppSource } from '../../shared'
import { FRAME_CONNECT, type FrameDown } from '../../shared/frame'
import { useSettings } from '@/hooks/use-settings'
import { appsClient } from '../client'
import { frameBuildInfo, type FrameBuildInfo } from './frame-builds'

/**
 * The iframes app pages run in (docs/adr/0007), and a spare one per installed app with a place in Renshi (a view in the
 * sidebar or in sessions' tabs), booted at idle, off screen. A spare gets the app's build as opening it would, is
 * connected, and loads the build's code ahead (`prepare`). Opening the app then moves it into place
 * (`Element.prototype.moveBefore` keeps its document: no reload) and starts it: the page renders at once. Another is
 * booted at idle after.
 */

/** A spare connected to Renshi, its page's code loading: the place starts it on `port` with `build`. */
export interface PreparedFrame {
  port: MessagePort
  build: FrameBuildInfo
  /** The installation's version it was built at. */
  version: string
}

/** An app page's iframe, loading or loaded. */
export interface PageFrame {
  element: HTMLIFrameElement
  /** Its document is loaded: the kit ran, it waits for Renshi's port. */
  loaded: Promise<void>
  /** Its origin (`renshi-app://<holder>.apps.renshi`), the only one the port is posted to. */
  origin: Promise<string>
  /** A spare's port and build, once connected. */
  prepared?: PreparedFrame
}

/** What a page may do in its frame: scripts, its own storage, forms, popups, confirm(), downloads. Never without `sandbox`: */
// the window's BlockingFocusWithoutUserActivation applies only to sandboxed frames (frame/CLAUDE.md).
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads'
const ALLOW = 'clipboard-read; clipboard-write; fullscreen'

const theme = (): 'dark' | 'light' => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

const originOf = (url: string) => url.slice(0, url.indexOf('/', url.indexOf('://') + 3))

/** The iframe's next load of its page (not the `about:blank` an iframe without an address loads when inserted). */
const pageLoad = (element: HTMLIFrameElement) =>
  new Promise<void>((resolve) => {
    const loaded = () => {
      if (!element.getAttribute('src')) return
      element.removeEventListener('load', loaded)
      resolve()
    }
    element.addEventListener('load', loaded)
  })

/** A new iframe for `source`'s page, its address asked of main. */
export function pageFrame(source: AppSource): PageFrame {
  const element = document.createElement('iframe')
  element.setAttribute('sandbox', SANDBOX)
  element.setAttribute('allow', ALLOW)
  element.style.cssText = `border: 0; display: block; background: transparent; color-scheme: ${theme()}`
  const loaded = pageLoad(element)
  const origin = appsClient.frameUrl(source, theme()).then((url) => {
    element.src = url
    return originOf(url)
  })
  return { element, loaded, origin }
}

/** Places the page frame in `place`: a spare moves without reloading; an iframe that must reload loads again. */
export function adopt(frame: PageFrame, place: HTMLElement): PageFrame {
  const moving = place as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }
  if (frame.element.isConnected && moving.moveBefore) {
    moving.moveBefore(frame.element, null)
    return frame
  }
  // Not in the document yet (its load is still to come), or no moveBefore: appending a loaded one loads it again, and
  // a new document waits for a port of its own.
  frame.prepared?.port.close()
  const again = frame.element.isConnected ? pageLoad(frame.element) : frame.loaded
  place.append(frame.element)
  return { element: frame.element, origin: frame.origin, loaded: again }
}

interface Spare {
  frame: PageFrame
  version: string
  /** Moved into a place: it is no longer prepared here. */
  taken?: boolean
}

const spares = new Map<string, Spare>()
let pool: HTMLDivElement | undefined

/** Where spares wait: off screen, out of the tab order and the accessibility tree, at the window's size. */
function sparePool(): HTMLDivElement {
  if (pool?.isConnected) return pool
  pool = document.createElement('div')
  pool.setAttribute('aria-hidden', 'true')
  pool.inert = true
  // Not an overlay: a session browser stays, and keys still reach the pages (use-overlay-open.ts).
  pool.setAttribute('data-overlay-ignore', '')
  pool.style.cssText = 'position: fixed; left: 0; top: 0; width: 0; height: 0; overflow: hidden; pointer-events: none'
  document.body.append(pool)
  return pool
}

function discard(spare: Spare) {
  spare.frame.prepared?.port.close()
  spare.frame.element.remove()
}

/**
 * The spare frame of an app, if one was booted: it leaves the pool. A spare prepared for another version of the app is
 * dropped (its code is not this version's).
 */
export function takeSpare(source: AppSource, version: string | number): PageFrame | undefined {
  const key = appKey(source)
  const spare = spares.get(key)
  spares.delete(key)
  if (spare) bootSoon()
  if (!spare) return
  spare.taken = true
  if (spare.version === String(version)) return spare.frame
  discard(spare)
  return undefined
}

/** Connects a spare once its page and the app's build are there, and has it load the build's code. */
async function prepare(spare: Spare, source: AppSource) {
  const { frame } = spare
  const [made, origin] = await Promise.all([appsClient.build(source), frame.origin, frame.loaded])
  const target = frame.element.contentWindow
  if (spare.taken || spares.get(appKey(source)) !== spare || !target) return
  const build = frameBuildInfo(appKey(source), spare.version, made)
  if (build.error) return
  const channel = new MessageChannel()
  target.postMessage({ type: FRAME_CONNECT }, origin, [channel.port2])
  channel.port1.postMessage({ type: 'prepare', build: build.built, uses: build.uses } satisfies FrameDown)
  frame.prepared = { port: channel.port1, build, version: spare.version }
}

function bootSpare({ source, version }: Wanted) {
  const key = appKey(source)
  if (spares.get(key)?.version === version) return
  const frame = pageFrame(source)
  frame.element.style.width = `${window.innerWidth}px`
  frame.element.style.height = `${window.innerHeight}px`
  sparePool().append(frame.element)
  const spare: Spare = { frame, version }
  spares.set(key, spare)
  prepare(spare, source).catch(() => {
    if (spares.get(key) !== spare) return
    spares.delete(key)
    discard(spare)
  })
}

interface Wanted {
  source: AppSource
  version: string
}

/** The installed apps with a place in Renshi: their spares. */
let wanted: Wanted[] = []
let idle: number | undefined

function bootSoon() {
  if (idle !== undefined) return
  idle = requestIdleCallback(
    () => {
      idle = undefined
      const keep = new Map(wanted.map((w) => [appKey(w.source), w.version]))
      for (const [key, spare] of spares) {
        if (keep.get(key) === spare.version) continue
        discard(spare)
        spares.delete(key)
      }
      for (const app of wanted) bootSpare(app)
    },
    { timeout: 2_000 }
  )
}

/** Keeps a spare frame for each installed app with a place in Renshi (App mounts it once). */
export function useSpareAppFrames() {
  const settings = useSettings()
  // Each placed installation at its version (`updatedAt`, as its places run it): a new version boots a new spare.
  const placed = (settings.apps ?? []).filter((app) => app.views.length).map((app) => `${app.id}@${app.updatedAt ?? 0}`)
  const ids = placed.join()
  useEffect(() => {
    wanted = ids
      ? ids.split(',').map((id) => {
          const at = id.lastIndexOf('@')
          return { source: { kind: 'installation', installationId: id.slice(0, at) }, version: id.slice(at + 1) }
        })
      : []
    if (wanted.length || spares.size) bootSoon()
  }, [ids])
}

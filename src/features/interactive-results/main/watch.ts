import type { FrameInput, ResultFailure } from '../shared'

/**
 * What only main can tell of a page shown in the window: the user's presses and keys before any page sees them, and a
 * load or a process that ended. The window hears nothing of either: Chromium gives a frame's input to the frame alone.
 */

/** What this reads of Electron's `WebFrameMain`. */
export interface WatchedFrame {
  readonly url: string
  readonly parent: WatchedFrame | null
}
/** What this reads of Electron's `MouseInputEvent`: `globalX`/`globalY` are on the screen, `x`/`y` in the frame it goes to. */
export interface MouseInput {
  type: string
  button?: string
  globalX?: number
  globalY?: number
}
/** What this reads of Electron's `Input`. */
export interface KeyInput {
  type: string
  key: string
  isAutoRepeat: boolean
  isComposing: boolean
}

/**
 * An image request of a frame: started, then ended as loaded, refused by its server (an expired address), not reached
 * (offline, or a server failing) or cancelled.
 */
export type ImageEvent = 'started' | 'loaded' | 'refused' | 'unreachable' | 'aborted'

/** How an image request that got an answer ended: an expired address answers 401, 403, 404 or 410. */
export function imageStatus(status: number): ImageEvent {
  return status < 400 ? 'loaded' : [401, 403, 404, 410].includes(status) ? 'refused' : 'unreachable'
}

/**
 * How one that got none ended (Chromium's `net::` names). Its server's answer blocked by Chromium (an expired signed
 * address's 403 often has an XML body, which ORB blocks) is `refused`.
 */
export function imageError(error: string): ImageEvent {
  if (error === 'net::ERR_ABORTED') return 'aborted'
  return /^net::ERR_BLOCKED_BY_(ORB|RESPONSE)$/.test(error) ? 'refused' : 'unreachable'
}

/** The window, as `electron.ts` gives it. */
export interface WatchedWindow {
  /** Where the page starts on the screen, and its zoom. */
  place(): { x: number; y: number; zoom: number }
  focusedFrame(): WatchedFrame | null
  onMouse(heard: (mouse: MouseInput) => void): void
  onKey(heard: (key: KeyInput) => void): void
  /** A frame, not the window's own document, shows a document. */
  onFrameShown(heard: (url: string, frame: WatchedFrame | undefined) => void): void
  onFrameFailed(heard: (url: string) => void): void
  /** An image request (`id`: Electron's, the same across its redirects) of the address a frame shows, as it starts and ends. */
  onImage(heard: (url: string, event: ImageEvent, id: number) => void): void
  every(ms: number, run: () => void): () => void
  later(ms: number, run: () => void): void
}

export interface WatchSink {
  input(input: FrameInput): void
  failed(url: string, reason: ResultFailure): void
}

/** The result pages, as `ResultPages` knows them. */
export interface KnownPages {
  has(url: string | undefined): boolean
  /** Whether the address is one a page could have: one that is not served any more shows an empty answer. */
  isAddress(url: string): boolean
  /** Whether its pictures are judged: only a page shown again from a saved result (a fresh one's cannot have expired). */
  judgesPictures(url: string): boolean
}

const GONE_MS = 2000
/** From a page's first lost picture, how long before it may be said to have lost them all; then how often it looks again. */
export const PICTURES_MS = 8000
const PICTURES_AGAIN_MS = 2000
/** Looks again while some request has not ended, this many times at most: one that never ends fails nothing. */
const PICTURES_LOOKS = 30

/** Electron throws on a frame that is gone, its process too. */
function urlOf(frame: WatchedFrame): string | undefined {
  try {
    return frame.url
  } catch {
    return undefined
  }
}

/** Watches `window` for `pages`; silent of the user while none is loaded. */
export function watchPages(window: WatchedWindow, pages: KnownPages, sink: WatchSink) {
  const shown = new Map<string, WatchedFrame>()
  /** The judged pages' image requests: started, ended, and how. */
  const pictures = new Map<string, { open: Set<number>; loaded: boolean; refused: number; unreachable: number; judging: boolean }>()
  let stop: (() => void) | undefined

  // Electron has no event for a frame's process that ended: its frame stops answering. One the window removed does too,
  // and nobody listens for it any more.
  const look = () => {
    for (const [url, frame] of shown) {
      if (urlOf(frame) !== undefined) continue
      shown.delete(url)
      pictures.delete(url)
      sink.failed(url, 'crashed')
    }
    if (shown.size) return
    stop?.()
    stop = undefined
  }

  window.onFrameShown((url, frame) => {
    if (!pages.has(url)) {
      if (pages.isAddress(url)) sink.failed(url, 'load')
      return
    }
    if (!frame) return
    shown.set(url, frame)
    stop ??= window.every(GONE_MS, look)
  })
  window.onFrameFailed((url) => {
    if (pages.isAddress(url)) sink.failed(url, 'load')
  })

  // A page shown again none of whose pictures loads, once every one it asked for has ended: their addresses expired (all
  // refused) or the network is gone. Its saved images may do better.
  window.onImage((url, event, id) => {
    if (!pages.judgesPictures(url)) return
    const seen = pictures.get(url) ?? { open: new Set<number>(), loaded: false, refused: 0, unreachable: 0, judging: false }
    pictures.set(url, seen)
    if (event === 'started') return void seen.open.add(id)
    seen.open.delete(id)
    if (event === 'loaded') seen.loaded = true
    if (event === 'refused') seen.refused++
    if (event === 'unreachable') seen.unreachable++
    if (seen.loaded || seen.judging || !(seen.refused + seen.unreachable)) return
    seen.judging = true
    const judge = (ms: number, looks: number) =>
      window.later(ms, () => {
        if (seen.loaded || pictures.get(url) !== seen || !shown.has(url)) return
        if (seen.open.size) return looks > 0 ? judge(PICTURES_AGAIN_MS, looks - 1) : undefined
        sink.failed(url, seen.unreachable ? 'offline' : 'expired')
      })
    judge(PICTURES_MS, PICTURES_LOOKS)
  })

  window.onMouse(({ type, button, globalX, globalY }) => {
    if (!shown.size || button !== 'left' || (type !== 'mouseDown' && type !== 'mouseUp')) return
    if (globalX === undefined || globalY === undefined) return
    const { x, y, zoom } = window.place()
    sink.input({ kind: type === 'mouseDown' ? 'press' : 'release', x: (globalX - x) / zoom, y: (globalY - y) / zoom })
  })

  /** The page that has the keyboard, itself or through a frame of its own. */
  const focused = (): string | undefined => {
    try {
      for (let frame = window.focusedFrame(); frame; frame = frame.parent) if (shown.has(frame.url)) return frame.url
    } catch {
      // Gone meanwhile.
    }
    return undefined
  }
  window.onKey(({ type, key, isAutoRepeat, isComposing }) => {
    if (!shown.size || type !== 'keyDown' || isAutoRepeat || isComposing) return
    const kind = key === 'Enter' || key === ' ' ? 'key' : key === 'Escape' ? 'escape' : undefined
    const url = kind && focused()
    if (url) sink.input({ kind, url })
  })
}

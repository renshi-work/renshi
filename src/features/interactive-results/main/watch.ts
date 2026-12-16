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
  every(ms: number, run: () => void): () => void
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
}

const GONE_MS = 2000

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
  let stop: (() => void) | undefined

  // Electron has no event for a frame's process that ended: its frame stops answering. One the window removed does too,
  // and nobody listens for it any more.
  const look = () => {
    for (const [url, frame] of shown) {
      if (urlOf(frame) !== undefined) continue
      shown.delete(url)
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

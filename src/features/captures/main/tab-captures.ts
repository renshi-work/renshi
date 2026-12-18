import type { WebContents, WebFrameMain } from 'electron'
import type { ViewportPreset } from '../../../shared/core/browsers'
import type { PageContext, Recording, RecordingPointer, RecordingVideo } from '../shared'
import { ElementPicker } from './picker'
import { BrowserRecorder, type CdpLease } from './recorder'
import type { PickResult } from './write'
import { withTimeout } from '../../../shared/core/async'
import { blobScript, loadedPicture, resourceBytes, SELECTION_SCRIPT, shapeSelection, type PictureBytes, type PictureSource, type ResourceTree, type SelectionRead } from './clip-read'

/**
 * What captures need of one tab of a session browser (the browser provides it; today `BrowserController`): its page and
 * CDP session, how it is shown, and a way to tell it its state changed.
 */
export interface CaptureTabHost {
  /** The tab's page. */
  readonly contents: WebContents
  /** A CDP command on the tab's page (the debugger is attached on first use). */
  cdp<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>
  /** A lease of the tab's debugger, shared with its other users, for a recording or a pick. */
  lease(): CdpLease
  /** The viewport preset the page is shown at. */
  viewport(): ViewportPreset
  /** Runs `capture` with the agent's cursor and glow left out of the page (they are the browser's). */
  withoutOverlay<T>(capture: () => Promise<T>): Promise<T>
  /** JPEG (base64) of the visible page, as bug reports take it (find's highlights left out too). */
  screenshot(quality: number): Promise<string>
  /** The tab is closed (or closing). */
  closed(): boolean
  /** Picking or recording started or stopped, or the recording's counts changed: the tab's state goes out again. */
  changed(): void
}

/** What `Page.getLayoutMetrics` gives (the css* fields since Chromium 92, the others before). */
interface LayoutMetrics {
  cssLayoutViewport?: Viewport
  layoutViewport: Viewport
  cssContentSize?: { width: number; height: number }
  contentSize: { width: number; height: number }
}
interface Viewport {
  pageX?: number
  pageY?: number
  clientWidth: number
  clientHeight: number
}

/** The frame of a page a clip reads: the one right-clicked (`ContextMenuParams.frame`); none: the focused one. */
export type ClipFrame = WebFrameMain | null | undefined

/** The isolated world a clip's scripts run in (the agent's overlay has 4044). */
const CLIP_WORLD = 4045

/** Chromium's largest image side, in pixels: full-page screenshots past it are scaled down. */
const MAX_CAPTURE_PX = 16_384

/**
 * What the user captures in one tab (`tab.captures`): the element picker, the recording, the pictures a screenshot is
 * cut from. One at a time: a recording refuses the others and the other way round.
 */
export class TabCaptures {
  private recorder: BrowserRecorder | null = null
  private picker: ElementPicker | null = null

  constructor(private host: CaptureTabHost) {}

  private get wc() {
    return this.host.contents
  }

  /** A recording is running in this tab. */
  get recording(): boolean {
    return !!this.recorder
  }

  /** The recording's progress, for the tab's state. */
  get progress() {
    return this.recorder?.progress
  }

  /** The user is choosing an element (the page's own right-click menu stays shut meanwhile). */
  get picking(): boolean {
    return !!this.picker?.active
  }

  /**
   * Starts recording what the user does in this tab into `folder`'s new folder; screencast frames go to `onFrame`, the
   * mouse pointer's place on them to `onPointer`.
   */
  async startRecording(
    folder: (id: string, startedAt: number) => string,
    onFrame: (jpeg: Buffer) => void,
    onPointer: (at: RecordingPointer) => void
  ) {
    if (this.recorder) throw new Error('This browser is already being recorded.')
    if (this.picking) throw new Error('Finish commenting on the element first.')
    const recorder = new BrowserRecorder(this.wc, () => this.host.lease(), folder, onFrame, () => this.host.changed(), onPointer)
    this.recorder = recorder
    try {
      await recorder.start()
    } catch (err) {
      recorder.abort()
      if (this.recorder === recorder) this.recorder = null
      throw err
    } finally {
      this.host.changed()
    }
  }

  /** The next piece of the recording's video. */
  appendVideo(chunk: Uint8Array): Promise<void> {
    if (!this.recorder) return Promise.reject(new Error('This browser is not being recorded.'))
    return this.recorder.appendVideo(chunk)
  }

  async stopRecording(video: RecordingVideo): Promise<Recording> {
    const recorder = this.recorder
    if (!recorder) throw new Error('This browser is not being recorded.')
    this.recorder = null
    try {
      return await recorder.stop(video)
    } finally {
      this.host.changed()
    }
  }

  /**
   * Lets the user click an element (or takes the one at `point` of the view: the page's right-click menu), then
   * describes it and screenshots the page with the element outlined. Null when they cancel (Escape or cancelPick).
   */
  async pickElement(point?: { x: number; y: number }): Promise<PickResult | null> {
    if (this.recorder) throw new Error('Stop recording before commenting on an element.')
    if (!point && this.picking) throw new Error('Already picking an element.')
    // One lease from the pick to the outlined screenshot.
    const lease = this.host.lease()
    const picker = new ElementPicker(this.wc, lease)
    try {
      let node: number | null
      if (point) {
        // The view's pixels are the page's CSS pixels times its zoom.
        const zoom = this.wc.getZoomFactor() || 1
        node = await picker.nodeAt(Math.round(point.x / zoom), Math.round(point.y / zoom))
      } else {
        this.picker = picker
        const picking = picker.pick()
        this.host.changed()
        try {
          node = await picking
        } finally {
          this.host.changed()
        }
      }
      if (node === null || this.host.closed()) return null
      const element = await picker.describe(node)
      const page = await this.pageContext()
      const screenshot = await picker
        .withOutline(node, () => this.host.screenshot(85))
        .then((data) => Buffer.from(data, 'base64'))
        .catch(() => null)
      return { page, element, screenshot }
    } finally {
      if (this.picker === picker) this.picker = null
      lease.release()
    }
  }

  cancelPick() {
    this.picker?.cancel()
  }

  /** Where the page is and how it is shown, for a capture. */
  private async pageContext(): Promise<PageContext> {
    const metrics = await this.host.cdp<LayoutMetrics>('Page.getLayoutMetrics')
    const vp = metrics.cssLayoutViewport ?? metrics.layoutViewport
    const dpr = Number(await this.wc.executeJavaScript('window.devicePixelRatio').catch(() => 1)) || 1
    return {
      url: this.wc.getURL(),
      title: this.wc.getTitle(),
      viewport: { width: vp.clientWidth, height: vp.clientHeight, dpr, preset: this.host.viewport() },
      scroll: { x: Math.round(vp.pageX ?? 0), y: Math.round(vp.pageY ?? 0) }
    }
  }

  /**
   * PNG of what the view shows now, exactly as the user sees it (the agent's cursor and glow left out), at the
   * screen's resolution: the picture a screenshot is cut from.
   */
  async captureView(): Promise<{ png: Buffer; page: PageContext }> {
    if (this.recorder) throw new Error('Stop recording before taking a screenshot.')
    if (this.picking) throw new Error('Finish commenting on the element first.')
    const page = await this.pageContext()
    const png = await withTimeout(
      this.host.withoutOverlay(async () => (await this.wc.capturePage()).toPNG()),
      15_000,
      'Screenshot'
    )
    if (!png.length) throw new Error('The page could not be captured.')
    return { png, page }
  }

  /** PNG of the whole page, scrolled out of view too; scaled down when it would pass Chromium's largest image. */
  async captureFullPage(): Promise<{ png: Buffer; width: number; height: number }> {
    const metrics = await this.host.cdp<LayoutMetrics>('Page.getLayoutMetrics')
    const content = metrics.cssContentSize ?? metrics.contentSize
    const dpr = Number(await this.wc.executeJavaScript('window.devicePixelRatio').catch(() => 1)) || 1
    const width = Math.max(1, Math.ceil(content.width))
    const height = Math.max(1, Math.ceil(content.height))
    const scale = Math.min(1, MAX_CAPTURE_PX / (width * dpr), MAX_CAPTURE_PX / (height * dpr))
    const res = await withTimeout(
      this.host.withoutOverlay(() =>
        this.host.cdp<{ data: string }>('Page.captureScreenshot', {
          format: 'png',
          clip: { x: 0, y: 0, width, height, scale },
          captureBeyondViewport: true
        })
      ),
      30_000,
      'Full-page screenshot'
    )
    return { png: Buffer.from(res.data, 'base64'), width, height }
  }

  // ---- clips -----------------------------------------------------------------

  /** The page has the keyboard (a clip made from it gives the window the keyboard only then). */
  hasKeyboard(): boolean {
    return !this.wc.isDestroyed() && this.wc.isFocused()
  }

  /** The page a clip comes from: its title and address. */
  clipPage(): { title: string; url: string } {
    return { title: this.wc.getTitle(), url: this.wc.getURL() }
  }

  /**
   * Runs a clip's script in `frame` (else the focused frame). The top frame runs it in an isolated world. An iframe runs
   * it in the page's own world, beside the page's scripts: `WebFrameMain` has no isolated world, and the recorder's way
   * (CDP `Page.createIsolatedWorld`) needs the frame's CDP id, which Electron does not map from a `WebFrameMain`, and a
   * session of its own for a cross-origin iframe. So an iframe's page can change what the script returns: it is the
   * page's either way, checked by main (`shapeSelection`), and its pictures are only ones that page loaded.
   */
  private inFrame(code: string, frame: ClipFrame): Promise<unknown> {
    const target = frame && !frame.isDestroyed() ? frame : (this.wc.focusedFrame ?? this.wc.mainFrame)
    const run = target.parent ? target.executeJavaScript(code) : this.wc.executeJavaScriptInIsolatedWorld(CLIP_WORLD, [{ code }])
    return withTimeout(run, 10_000, 'Reading the page')
  }

  /** The selection of `frame` (else the focused one): its text and pictures' addresses; null when nothing is selected. */
  async readSelection(frame?: ClipFrame): Promise<SelectionRead | null> {
    return shapeSelection(await this.inFrame(SELECTION_SCRIPT, frame).catch(() => null))
  }

  /**
   * How a clip reads its pictures here: http(s) ones from the page's own resources over CDP (what it loaded, never a new
   * request: the page names the addresses), `blob:` addresses in `frame`.
   */
  pictures(frame?: ClipFrame): PictureSource {
    return {
      loaded: (url) => withTimeout(this.loadedPicture(url), 10_000, 'Reading a picture').catch(() => null),
      blob: async (url) => {
        const data = await this.inFrame(blobScript(url), frame).catch(() => null)
        return typeof data === 'string' ? data : null
      }
    }
  }

  /**
   * The picture the page loaded at `url` (its top frame or a same-process iframe: a cross-origin one's resources are
   * another target's, so its pictures are not read), through a lease of the tab's debugger.
   */
  private async loadedPicture(url: string): Promise<PictureBytes | null> {
    const lease = this.host.lease()
    try {
      // The resource agent answers only once enabled; the lease's last release detaches the debugger, which ends it.
      await lease.send('Page.enable')
      const { frameTree } = await lease.send<{ frameTree: ResourceTree }>('Page.getResourceTree')
      const found = loadedPicture(frameTree, url)
      if (!found) return null
      const content = await lease.send<{ content: string; base64Encoded: boolean }>('Page.getResourceContent', { frameId: found.frameId, url })
      const bytes = resourceBytes(content)
      return bytes && { bytes, type: found.mimeType }
    } finally {
      lease.release()
    }
  }

  /** The tab's page went away (or the tab is disposed): a recording stops without keeping anything, a pick is cancelled. */
  dispose() {
    this.picker?.cancel()
    this.recorder?.abort()
    this.recorder = null
  }

  /** The page was destroyed: the recording is dropped (the pick resolves on its own). */
  abort() {
    this.recorder?.abort()
    this.recorder = null
  }
}

import { join } from 'node:path'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type {
  Annotation,
  Capture,
  CaptureBrowser,
  ElementPick,
  FullPageCapture,
  PageContext,
  Recording,
  RecordingPointer,
  RecordingVideo,
  Screenshot,
  ScreenshotFrame,
  ScreenshotSave
} from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import type { TabCaptures } from './tab-captures'
import { rewriteScreenshot, writeAnnotation, writeScreenshot, type PickResult, type PngCodec } from './write'

/**
 * What captures need of one browser of the session (the browsers provide it; today `WorkspaceBrowser`): how a capture
 * names it, who drives it, and its tabs' captures.
 */
export interface CaptureSource {
  /** How a capture made in it names it (its name and kind as they are now). */
  readonly capture: CaptureBrowser
  /** The chat whose agent drives it; unset: the user's own. */
  readonly driver?: ChatId
  /** The active tab's captures (a tab opens on the session's start page when every one was closed). */
  current(): TabCaptures
  /** The captures of the tabs it has open (none before it was first used). */
  openTabs(): readonly TabCaptures[]
}

/** An open chat of the session, as captures see it. */
export interface CaptureChat {
  /** Its badge number ("chat 2"). */
  slot: number
  /** Its agent is working now. */
  running: boolean
}

/**
 * The session's Attachables of the capture kinds (the core ledger's view; this feature never sees the others): `add` with
 * no chat keeps one for a new chat (`NewChatOptions.captures`); `require` finds any Attachable, a sent message's copy
 * included; `folder` gives a capture its <session files folder>/<recordings|annotations|screenshots>/<time>-<id>.
 */
export type CapturesLedger = Pick<AttachablesView<Capture>, 'list' | 'add' | 'changed' | 'require' | 'wasSent' | 'replace' | 'folder'>

/** What a session's captures need from the session. */
export interface CapturesHost {
  attachables: CapturesLedger
  /** One of the session's browsers, undefined once it is closed. */
  browser(id: BrowserId): CaptureSource | undefined
  /** One of the session's open chats, undefined for any other. */
  chat(id: ChatId): CaptureChat | undefined
  /** The chat shown with the session. */
  chatOnScreen(): ChatId
  /** Reads the PNGs the renderer sends (Electron's `nativeImage` in the app). */
  images: PngCodec
  /** A screencast frame of a recording in progress (the renderer encodes the video). */
  frame(browserId: BrowserId, jpeg: Buffer): void
  /** Where the mouse pointer is on a recording's frames (null: off the page), drawn on the video. */
  pointer(browserId: BrowserId, at: RecordingPointer): void
}

/** One browser's capture in progress. */
interface BrowserCapture {
  /** The element the user picked last, until they save their comment on it or cancel. */
  pick?: PickResult
  /** The page as it was when the user started a screenshot, until they keep it or cancel. */
  shot?: { page: PageContext }
  /** The chat a recording in progress goes to (the one on screen when it started). */
  recordingFor?: ChatId
}

const asDataUrl = (type: string, data: Buffer) => `data:${type};base64,${data.toString('base64')}`

/**
 * What the user captures in the session's browsers (`session.captures`, GLOSSARY.md "Capture"): element comments,
 * screenshots and recordings, kept in the session's files folder and attached to a chat's next message (the chat on
 * screen, another one, or none yet for a new chat). A session slice.
 */
export class SessionCaptures {
  private browsers = new Map<BrowserId, BrowserCapture>()

  constructor(private host: CapturesHost) {}

  private source(id: BrowserId): CaptureSource {
    const browser = this.host.browser(id)
    if (!browser) throw new Error('That browser is closed.')
    return browser
  }

  private state(id: BrowserId): BrowserCapture {
    let state = this.browsers.get(id)
    if (!state) this.browsers.set(id, (state = {}))
    return state
  }

  /** A chat of this session a capture goes to; null: for a new chat. */
  private target(chatId: ChatId | null): ChatId | null {
    if (chatId && !this.host.chat(chatId)) throw new Error('That chat is in another session.')
    return chatId
  }

  /** The agent driving the browser is working: its clicks would land in the picker or the recording as the user's. */
  private refuseWhileDriven(browser: CaptureSource, what: string) {
    const driver = browser.driver ? this.host.chat(browser.driver) : undefined
    if (driver?.running) throw new Error(`Stop chat ${driver.slot}'s agent before ${what} in ${browser.capture.name}.`)
  }

  /** Keeps a new capture, attached to `chatId`'s next message; with none, kept in Captures for a new chat's first message. */
  private keep(capture: Capture, chatId: ChatId | null) {
    if (chatId) capture.capturedIn ??= chatId
    this.host.attachables.add(capture, chatId)
    this.host.attachables.changed()
  }

  /** The chat a recording of the browser goes to unless another is picked when it stops. */
  recordingFor(id: BrowserId): ChatId | undefined {
    return this.browsers.get(id)?.recordingFor
  }

  // ---- element comments ------------------------------------------------------

  /** Lets the user pick an element, or takes the one at `point` of the view (the page's right-click menu). */
  async pickElement(id: BrowserId, point?: { x: number; y: number }): Promise<ElementPick | null> {
    const browser = this.source(id)
    this.refuseWhileDriven(browser, 'commenting on the page')
    const state = this.state(id)
    delete state.pick
    const pick = await browser.current().pickElement(point)
    if (!pick) return null
    state.pick = pick
    return { page: pick.page, element: pick.element, screenshot: pick.screenshot && asDataUrl('image/jpeg', pick.screenshot) }
  }

  /** Stops picking; what was picked or frozen for a screenshot is forgotten. */
  cancelPick(id: BrowserId) {
    const browser = this.host.browser(id)
    if (!browser) return
    const state = this.browsers.get(id)
    if (state) {
      delete state.pick
      delete state.shot
    }
    for (const tab of browser.openTabs()) tab.cancelPick()
  }

  /** The browser's last pick becomes a comment, attached to `chatId`'s next message; null: kept in Captures for a new chat's first message. */
  saveAnnotation(id: BrowserId, chatId: ChatId | null, feedback: string): Annotation {
    const browser = this.source(id)
    const to = this.target(chatId)
    const state = this.state(id)
    const text = feedback.trim()
    if (!state.pick) throw new Error('Pick an element first.')
    if (!text) throw new Error('Write what should change.')
    const annotation = { ...writeAnnotation((i, at) => this.host.attachables.folder('annotation', i, at), state.pick, text), browser: browser.capture }
    delete state.pick
    this.keep(annotation, to)
    return annotation
  }

  // ---- screenshots -----------------------------------------------------------

  /**
   * Freezes the browser's page for a screenshot: a picture of what it shows now, kept with its page until the user
   * keeps the screenshot or cancels. Unlike commenting it works while an agent drives the browser: nothing is clicked.
   */
  async startScreenshot(id: BrowserId): Promise<ScreenshotFrame> {
    const browser = this.source(id)
    const state = this.state(id)
    delete state.shot
    const { png, page } = await browser.current().captureView()
    state.shot = { page }
    return { image: asDataUrl('image/png', png), page }
  }

  /** The whole page of the browser being screenshotted. */
  async fullPageScreenshot(id: BrowserId): Promise<FullPageCapture> {
    const browser = this.source(id)
    if (!this.browsers.get(id)?.shot) throw new Error('Take the screenshot again.')
    const { png, width, height } = await browser.current().captureFullPage()
    return { image: asDataUrl('image/png', png), width, height }
  }

  /** The finished screenshot goes to Captures, attached to `chatId`'s next message; null: for a new chat's first message. */
  saveScreenshot(id: BrowserId, chatId: ChatId | null, shot: ScreenshotSave): Screenshot {
    const browser = this.source(id)
    const to = this.target(chatId)
    const state = this.state(id)
    if (!state.shot) throw new Error('Take the screenshot again.')
    const screenshot = writeScreenshot(this.screenshotFolder, this.host.images, { page: state.shot.page, browser: browser.capture }, shot)
    delete state.shot
    this.keep(screenshot, to)
    return screenshot
  }

  cancelScreenshot(id: BrowserId) {
    const state = this.browsers.get(id)
    if (state) delete state.shot
  }

  private screenshotFolder = (id: string, createdAt: number) => this.host.attachables.folder('screenshot', id, createdAt)

  /**
   * A screenshot reopened in the editor: saved over itself while no message carried it, else kept as a new one
   * attached to `chatId`'s next message, so what was sent stays as it was.
   */
  updateScreenshot(chatId: ChatId, artifactId: string, shot: ScreenshotSave): Screenshot {
    const to = this.target(chatId)
    const current = this.host.attachables.require(artifactId) as Capture
    if (current.kind !== 'screenshot') throw new Error('That is not a screenshot.')
    if (this.host.attachables.wasSent(current)) {
      const source = current.edit && join(current.dir, current.edit.source)
      const origin = { page: current.page, browser: current.browser, name: current.name, sourceFrom: source }
      const copy = writeScreenshot(this.screenshotFolder, this.host.images, origin, shot)
      this.keep(copy, to)
      return copy
    }
    const updated = rewriteScreenshot(this.host.images, current, shot)
    this.host.attachables.replace(current, updated)
    this.host.attachables.changed()
    return updated
  }

  /** An image pasted or dropped into the message box: a screenshot without a page, attached to `chatId`'s next message. */
  importScreenshot(chatId: ChatId, png: Uint8Array, name?: string): Screenshot {
    const to = this.target(chatId)
    const picture = this.host.images.decode(Buffer.from(png))
    if (!picture) throw new Error('That image could not be read.')
    const { width, height } = picture
    const screenshot = writeScreenshot(
      this.screenshotFolder,
      this.host.images,
      { name: typeof name === 'string' ? name.slice(0, 200) : undefined },
      { png, scope: 'image', rect: { x: 0, y: 0, width, height }, edit: { source: png, of: 'image', crop: { x: 0, y: 0, w: width, h: height }, marks: [], cssPerPx: 1 } }
    )
    this.keep(screenshot, to)
    return screenshot
  }

  // ---- recordings ------------------------------------------------------------

  /** Records the browser's active page for `chatId` (the chat on screen when it starts), unless another is picked at stop. */
  async startRecording(id: BrowserId, chatId: ChatId) {
    const browser = this.source(id)
    this.target(chatId)
    this.refuseWhileDriven(browser, 'recording')
    const state = this.state(id)
    // Set first: the recording's state names it from its first update.
    state.recordingFor = chatId
    try {
      await browser.current().startRecording(
        (i, at) => this.host.attachables.folder('recording', i, at),
        (jpeg) => this.host.frame(id, jpeg),
        (at) => this.host.pointer(id, at)
      )
    } catch (err) {
      delete state.recordingFor
      throw err
    }
  }

  /**
   * Stops the recording; it goes to `target` (a chat of this session, or null: kept for a new chat's first message),
   * by default to the chat it was started for (else the one on screen).
   */
  /** The next piece of the browser's recording video, for the tab the recording started on. */
  recordingChunk(id: BrowserId, bytes: Uint8Array): Promise<void> {
    const tab = this.source(id).openTabs().find((t) => t.recording)
    if (!tab) return Promise.reject(new Error('This browser is not being recorded.'))
    return tab.appendVideo(bytes)
  }

  async stopRecording(id: BrowserId, video: RecordingVideo, target?: ChatId | null): Promise<Recording | undefined> {
    const browser = this.source(id)
    if (target) this.target(target)
    // The recording stays on the tab it started on, whichever tab is shown now.
    const tab = browser.openTabs().find((t) => t.recording)
    const started = this.browsers.get(id)?.recordingFor
    const chat = target !== undefined ? target : (started && this.host.chat(started) ? started : this.host.chatOnScreen())
    const state = this.browsers.get(id)
    if (state) delete state.recordingFor
    if (!tab) return
    const recording = { ...(await tab.stopRecording(video)), browser: browser.capture }
    this.keep(recording, chat)
    return recording
  }

  /** The browser closed: what it had picked or frozen is forgotten. */
  browserClosed(id: BrowserId) {
    this.browsers.delete(id)
  }
}

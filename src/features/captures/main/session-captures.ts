import { join } from 'node:path'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Track } from '../../../shared/core/telemetry-events'
import {
  clipBrowserFate,
  isClip,
  type Annotation,
  type Capture,
  type CaptureBrowser,
  type CapturesEvents,
  type Clip,
  type ClipBrowser,
  type ClipBrowserFate,
  type ElementPick,
  type FullPageCapture,
  type PageContext,
  type Recording,
  type RecordingPointer,
  type RecordingVideo,
  type Screenshot,
  type ScreenshotFrame,
  type ScreenshotSave
} from '../shared'
import type { AttachablesView } from '../../../main/attachables/kind'
import { readPicture, type PictureBytes } from './clip-read'
import type { ClipFrame, TabCaptures } from './tab-captures'
import { rewriteScreenshot, writeAnnotation, writeClip, writeScreenshot, type PickResult, type PngCodec } from './write'

/**
 * What captures need of one browser of the session (the browsers provide it; today `WorkspaceBrowser`): how a capture
 * names it, who drives it, and its tabs' captures.
 */
export interface CaptureSource {
  /** How a capture made in it names it (its name and kind as they are now). */
  readonly capture: CaptureBrowser
  /** How a clip made in it names it: its id, name and identity as they are now. */
  readonly clip: ClipBrowser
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
  /** It has browser tools (a profile; "No profile" has none), so it can be given a browser. */
  hasBrowser: boolean
}

/** What a clip is made of: the image right-clicked (its address and alternative text), or the selection. */
export type ClipRequest = { clip: 'image'; srcURL: string; alt?: string; frame?: ClipFrame } | { clip: 'selection'; frame?: ClipFrame }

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
  /**
   * Gives one of its browsers to an open chat (`SessionBrowsers.setDriver`), whose agent reads a note about it with
   * its next message. Throws when that is refused.
   */
  giveBrowser(browserId: BrowserId, chatId: ChatId): void
  /** A clip was made and attached (the composer rings its pill). */
  clipAdded(event: CapturesEvents['clipAdded']): void
  /** "Add Image to Chat" made no clip: the picture could not be read. */
  clipFailed(event: CapturesEvents['clipFailed']): void
  /** Gives the app window the keyboard (a clip made from the page's menu or ⌃⇧Q: the caret goes to the message box). */
  focusWindow(): void
  track: Track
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

/** A clip's page address is cut past this many characters (a page can write anything into its own address). */
export const MAX_CLIP_URL = 2000

/** The page a clip comes from, its address cut at MAX_CLIP_URL and then marked "…". */
export function clipPage(page: { title: string; url: string }): { title: string; url: string } {
  return page.url.length > MAX_CLIP_URL ? { title: page.title, url: `${page.url.slice(0, MAX_CLIP_URL)}…` } : page
}

const asDataUrl = (type: string, data: Buffer) => `data:${type};base64,${data.toString('base64')}`

/**
 * What the user captures in the session's browsers (`session.captures`, GLOSSARY.md "Capture"): element comments,
 * screenshots, recordings and clips, kept in the session's files folder and attached to a chat's next message (the chat
 * on screen, another one, or none yet for a new chat). A session slice: sending a clip gives its browser to the chat.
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

  // ---- clips -----------------------------------------------------------------

  /**
   * "Add Image to Chat" or "Add Selection to Chat" (the page's menu, ⌃⇧Q) in the browser's active tab: a clip attached
   * to the next message of the chat on screen. An image that cannot be read makes none (`clipFailed`); a selection's
   * pictures that cannot be read are left out and counted. Null when nothing was made (no selection, browser closed).
   */
  async addClip(id: BrowserId, request: ClipRequest): Promise<Clip | null> {
    const browser = this.host.browser(id)
    if (!browser) return null
    const tab = browser.current()
    // The chat on screen now, not after the reads: the user may switch chats meanwhile.
    const chat = this.host.chatOnScreen()
    const page = clipPage(tab.clipPage())
    const source = tab.pictures(request.frame)
    let text: Clip['text']
    let pictures: (PictureBytes | null)[]
    if (request.clip === 'image') {
      pictures = [await readPicture(request.srcURL, source)]
    } else {
      const selection = await tab.readSelection(request.frame)
      if (!selection) return null
      if (selection.text) text = selection.cut ? { value: selection.text, cut: true } : { value: selection.text }
      pictures = await Promise.all(selection.images.map((url) => readPicture(url, source)))
    }
    const read = pictures.filter((p): p is PictureBytes => !!p)
    let clip: Clip
    try {
      clip = writeClip((i, at) => this.host.attachables.folder('clip', i, at), this.host.images, {
        clip: request.clip,
        text,
        alt: request.clip === 'image' ? request.alt?.replace(/\s+/g, ' ').trim().slice(0, 500) || undefined : undefined,
        pictures: read,
        unread: pictures.length - read.length,
        browser: (this.host.browser(id) ?? browser).clip,
        page
      })
    } catch {
      this.host.clipFailed({ browserId: id, reason: 'picture' })
      return null
    }
    this.keep(clip, chat)
    // The page had the keyboard (its menu, ⌃⇧Q): the window takes it for the caret in the message box, unless the
    // user went elsewhere while the clip was read.
    if (tab.hasKeyboard()) this.host.focusWindow()
    this.host.clipAdded({ browserId: id, chatId: chat, clipId: clip.id, unread: clip.unread ?? 0 })
    this.host.track('capture_added', { kind: 'clip', clip: clip.clip, pictures: clip.pictures.length, cut: !!clip.text?.cut, target: 'on_screen' })
    return clip
  }

  /**
   * A message goes out in `chatId` carrying these attachables: each clip's browser, once per browser and in order, is
   * given to the chat unless it was closed, the chat has no browser tools, or a chat (this one or another) drives it.
   * A clip whose browser was given goes out as a copy marked `given` (its sent pill's card says so; the kept clip, which
   * can be attached again, stays unmarked). Runs before the chat collects its notes, so the given browser's note goes
   * with this message. Never throws: a refusal leaves the browser where it is.
   */
  beforeSend(chatId: ChatId, attachables: { kind: string }[]) {
    const fates = new Map<BrowserId, ClipBrowserFate>()
    attachables.forEach((clip, i) => {
      if (!isClip(clip)) return
      let fate = fates.get(clip.browser.id)
      if (!fate) {
        fate = this.giveOnSend(clip, chatId)
        fates.set(clip.browser.id, fate)
      }
      this.host.track('clip_sent', { browser: fate })
      if (fate !== 'given') return
      const given: Clip = { ...clip, given: true }
      attachables[i] = given
    })
  }

  private giveOnSend(clip: Clip, chatId: ChatId): ClipBrowserFate {
    const fate = () => {
      const browser = this.host.browser(clip.browser.id)
      const browsers = browser ? [{ id: clip.browser.id, driver: browser.driver }] : []
      return clipBrowserFate(clip, browsers, { id: chatId, hasBrowser: !!this.host.chat(chatId)?.hasBrowser }).fate
    }
    const before = fate()
    if (before !== 'given') return before
    try {
      this.host.giveBrowser(clip.browser.id, chatId)
      return 'given'
    } catch {
      // Refused (its driver's agent acts in it…): it stays where it is.
      const now = fate()
      return now === 'given' ? 'other_chat' : now
    }
  }

  /** The browser closed: what it had picked or frozen is forgotten. */
  browserClosed(id: BrowserId) {
    this.browsers.delete(id)
  }
}

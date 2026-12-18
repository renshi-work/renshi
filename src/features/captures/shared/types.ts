/**
 * The captures feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { BrowserKind, ViewportPreset } from '../../../shared/core/browsers'

export type RecordingStepKind = 'navigate' | 'click' | 'fill' | 'select' | 'check' | 'key' | 'drag'

/** One thing the user did in the browser while recording. */
export interface RecordingStep {
  /** Milliseconds since the recording started. */
  at: number
  kind: RecordingStepKind
  /** Human-readable, e.g. 'Click button "Save"'. */
  text: string
  url: string
  /** Screenshot taken just after the step, relative to the recording folder. */
  frame?: string
  /** The element the step acted on (for a drag, the dragged one). Missing on navigations and on older recordings. */
  target?: StepTarget
}

/** How to find the element a recording step acted on, built like `ElementRef`'s selector and locator. */
export interface StepTarget {
  tag: string
  /** Shortest unique CSS selector. */
  selector: string
  /** Playwright locator without the `page.` prefix, e.g. `getByRole('button', { name: 'Save' })`. */
  locator: string
  testId?: string
  /** URL of the iframe the element is in, when it is not the top page. */
  frameUrl?: string
}

/** Something that went wrong in the page while recording. */
export interface RecordingIssue {
  at: number
  kind: 'console' | 'exception' | 'network'
  text: string
  url: string
}

/**
 * Where the mouse pointer is over a recording's page, for the video: `x` and `y` place its tip and `size` is its
 * height, each a fraction (0..1) of the screencast frame's width or height. Null: the pointer is off the page.
 */
export type RecordingPointer = { x: number; y: number; size: number } | null

/** A browser recording the user made to hand to the agent. */
export interface Recording {
  kind: 'recording'
  id: string
  /** Absolute folder holding the video, step screenshots and recording.json. */
  dir: string
  createdAt: number
  /** The chat it was captured in. */
  capturedIn?: ChatId
  /** The browser it was captured in. */
  browser?: CaptureBrowser
  /** Video file name inside `dir`, when one was encoded. */
  video?: string
  startedAt: number
  durationMs: number
  startUrl: string
  steps: RecordingStep[]
  issues: RecordingIssue[]
}

/** The element the user pointed at in the browser. */
export interface ElementRef {
  /** Role and accessible name, e.g. 'button "Save"'. */
  description: string
  tag: string
  /** CSS selector that matches only this element in its document. */
  selector: string
  /** Playwright locator, e.g. "getByRole('button', { name: 'Save' })". */
  locator: string
  /** Its visible text, shortened. */
  text?: string
  /** Its outer HTML, shortened. */
  html: string
  /** CSS pixels, relative to the viewport of the element's frame. */
  rect: { x: number; y: number; width: number; height: number }
  /** Components rendering it, innermost first (React and Vue development builds). */
  components?: string[]
  /** Source location of the innermost component, when the development build exposes it. */
  source?: string
  /** Set when the element is inside an iframe. */
  frameUrl?: string
}

/** The browser a capture was made in, as named then. */
export interface CaptureBrowser {
  name: string
  kind: BrowserKind
}

/** Where the browser was when something was captured. */
export interface PageContext {
  url: string
  title: string
  viewport: { width: number; height: number; dpr: number; preset: ViewportPreset }
  scroll: { x: number; y: number }
}

/** Feedback the user wrote about one element of the page. */
export interface Annotation {
  kind: 'annotation'
  id: string
  /** Absolute folder holding the screenshot and annotation.json. */
  dir: string
  createdAt: number
  /** The chat it was captured in. */
  capturedIn?: ChatId
  /** The browser it was captured in. */
  browser?: CaptureBrowser
  feedback: string
  page: PageContext
  element: ElementRef
  /** Screenshot of the viewport with the element outlined, file name inside `dir`. */
  screenshot?: string
}

/**
 * What a screenshot shows: an area the user dragged, everything on screen, the whole page scrolled out of view too, or
 * an image the user pasted or dropped into the message box (`image`, no page).
 */
export type ScreenshotScope = 'area' | 'visible' | 'full' | 'image'

/** The picture a screenshot was cut from: the browser view, the whole page, or a pasted image. */
export type ScreenshotSource = 'view' | 'full' | 'image'

export type MarkColor = 'red' | 'yellow' | 'blue' | 'green'

/** Something the user drew on a screenshot, in pixels of its source picture. A number's label is its rank among the numbers. */
export type ScreenshotMark =
  | { id: string; kind: 'box' | 'highlight' | 'blur'; color: MarkColor; x: number; y: number; w: number; h: number }
  | { id: string; kind: 'arrow'; color: MarkColor; x1: number; y1: number; x2: number; y2: number }
  | { id: string; kind: 'number'; color: MarkColor; x: number; y: number }
  /** `size` is the font size in source pixels; `x`/`y` its top-left corner. */
  | { id: string; kind: 'text'; color: MarkColor; x: number; y: number; text: string; size: number }
  /** A freehand line through `points` ([x, y], at least two), simplified when the stroke ended. */
  | { id: string; kind: 'pen'; color: MarkColor; points: [number, number][] }

/** How many marks of each kind the user drew on a screenshot, and what they wrote on it. Older screenshots only have the first three. */
export interface ScreenshotMarks {
  boxes: number
  arrows: number
  blurs: number
  numbers?: number
  highlights?: number
  /** Freehand drawings (Pen); missing on screenshots made before it. */
  pens?: number
  texts?: string[]
}

/** What reopening a screenshot in the editor needs: the uncropped picture, the crop and the marks, still editable. */
export interface ScreenshotEdit {
  /** PNG file name inside the screenshot's folder. */
  source: string
  of: ScreenshotSource
  /** In pixels of the source. */
  crop: { x: number; y: number; w: number; h: number }
  marks: ScreenshotMark[]
  /** CSS pixels of the page per pixel of the source (1 for a pasted image). */
  cssPerPx: number
}

/** A picture of the browser's page the user took (cropped, maybe marked up), or an image they pasted, to hand to the agent. */
export interface Screenshot {
  kind: 'screenshot'
  id: string
  /** Absolute folder holding the image and screenshot.json. */
  dir: string
  createdAt: number
  /** The chat it was captured in. */
  capturedIn?: ChatId
  /** The browser it was captured in. */
  browser?: CaptureBrowser
  /** Missing for a pasted image. */
  page?: PageContext
  scope: ScreenshotScope
  /**
   * What it shows, in CSS pixels: of the browser view as it was on screen (area, visible), or of the whole
   * page from its top-left corner (full, and an area of it when `edit.of` is `full`). In pixels for an image.
   */
  rect: { x: number; y: number; width: number; height: number }
  marks: ScreenshotMarks
  /** PNG file name inside `dir`. */
  image: string
  /** The image's size in pixels. */
  size: { width: number; height: number }
  /** Small JPEG of its top for chips, file name inside `dir`. */
  thumbnail?: string
  /** Screenshots from before the editor could reopen them have none. */
  edit?: ScreenshotEdit
  /** A pasted or dropped image's file name, when it had one. */
  name?: string
}

/** The browser's page frozen for a screenshot: what it showed when the user asked, as a PNG data URL. */
export interface ScreenshotFrame {
  image: string
  page: PageContext
}

/** The whole page captured for a screenshot (PNG data URL) and its size in CSS pixels. */
export interface FullPageCapture {
  image: string
  width: number
  height: number
}

/** The finished screenshot the renderer cropped and marked up, to keep in Captures. */
export interface ScreenshotSave {
  png: Uint8Array
  scope: ScreenshotScope
  rect: { x: number; y: number; width: number; height: number }
  /** `source` is the uncropped picture's PNG, or null to keep the one the screenshot being edited has. */
  edit: Omit<ScreenshotEdit, 'source'> & { source: Uint8Array | null }
}

/** An element the user just picked, waiting for their feedback before it becomes an Annotation. */
export interface ElementPick {
  page: PageContext
  element: ElementRef
  /** JPEG data URL with the element outlined. */
  screenshot: string | null
}

/** The browser a clip came from, as named then: its id goes with the message, to give the browser to the chat. */
export interface ClipBrowser {
  id: BrowserId
  name: string
  /** BrowserIdentity.id; none for a Private browser. */
  identity?: string
  /** The identity's name then (for the agent's "identity ‹name›"). */
  identityName?: string
}

/** A picture of a clip, kept in its folder. */
export interface ClipPicture {
  /** File name inside the clip's `dir`. */
  file: string
  /** The image's size in pixels. */
  width: number
  height: number
}

/**
 * Something of a page the user added to the chat from its right-click menu (or ⌃⇧Q): an image, or a selection of text
 * with or without pictures. It carries its browser, which sending gives to the chat.
 */
export interface Clip {
  kind: 'clip'
  id: string
  /** Absolute folder holding the pictures and clip.json. */
  dir: string
  createdAt: number
  /** The chat it was captured in. */
  capturedIn?: ChatId
  /** 'image': one picture of the page; 'selection': the selected text and the pictures in it, in order. */
  clip: 'image' | 'selection'
  /** A selection's words (Markdown-ish plain text); `cut`: longer than kept. */
  text?: { value: string; cut?: true }
  /** In the page's order; a selection holds at most 10. */
  pictures: ClipPicture[]
  /** An image's alternative text, as the page gives it. */
  alt?: string
  /** Pictures of the selection that could not be read (left out). */
  unread?: number
  browser: ClipBrowser
  page: { title: string; url: string }
  /** Sending it gave its browser to the chat (main sets it on send): its sent pill's card says so. */
  given?: true
}

/** Anything the user captures in the browser: what the Captures tab lists. */
export type Capture = Recording | Annotation | Screenshot | Clip

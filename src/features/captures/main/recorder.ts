import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { appendFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MouseInputEvent, WebContents } from 'electron'
import type { Recording, RecordingIssue, RecordingPointer, RecordingStep, RecordingStepKind, StepTarget } from '../shared'
import { errorMessage } from '../../../shared/core/errors'

type MouseListener = (event: unknown, mouse: Pick<MouseInputEvent, 'type' | 'x' | 'y'>) => void

/** The page a recorder listens to: Electron's `WebContents` in the app, a fake in the tests. */
export type RecordedPage = Pick<WebContents, 'getURL' | 'isDestroyed'> & {
  /** Every mouse event over the view (iframes included), in its coordinates: the pointer drawn on the video. */
  on(event: 'before-mouse-event', listener: MouseListener): unknown
  off(event: 'before-mouse-event', listener: MouseListener): unknown
}

/** What a screencast frame shows of the view (CDP `Page.ScreencastFrameMetadata`, in DIP). */
export interface ScreencastArea {
  deviceWidth: number
  deviceHeight: number
  offsetTop: number
}

/** The pointer's height on the video, in DIP of the page: the size of the system's arrow. */
const POINTER_DIP = 20
/** The pointer goes to the video at most this often (ms), the last position always. */
const POINTER_MS = 33

/** The mouse at `mouse` (view coordinates) as a place on the screencast frame, or null when it is off the page. */
export function pointerInFrame(mouse: { x: number; y: number }, area: ScreencastArea): RecordingPointer {
  const { deviceWidth: w, deviceHeight: h, offsetTop } = area
  if (!(w > 0 && h > 0)) return null
  const x = mouse.x / w
  const y = (mouse.y - offsetTop) / h
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y, size: POINTER_DIP / h }
}

/**
 * A hold on the tab's debugger, shared with its other users (the browser gives browsers' `debuggerLease`): commands
 * and events of the page (`sessionId` unset) and of the sessions attached under it.
 */
export interface CdpLease {
  readonly attached: boolean
  send<T = unknown>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T>
  onEvent(listener: (method: string, params: never, sessionId?: string) => void): () => void
  /** Ends the hold; the debugger detaches after the last one. */
  release(): void
}

/** The page-side listener lives in its own JS world, invisible to the app under test. */
const WORLD = 'renshi-recorder'
const BINDING = '__renshiRecord'
const MAX_STEPS = 500
const MAX_ISSUES = 100
const MAX_FRAMES = 80
/** How long after a step its screenshot is taken, so it shows the result. */
const FRAME_DELAY_MS = 700

/**
 * Runs inside every frame of the page (isolated world) and reports trusted
 * user input as readable steps: 'Click button "Save"', 'Type "abc" into textbox "Email"'.
 * Every press is recorded, including clicks into fields and presses the page
 * swallows (no click event), in the order the user did them: text typed in a
 * field is recorded before whatever the next press or key does.
 */
function pageRecorder(binding: string) {
  const g = globalThis as unknown as Record<string, unknown> & { __renshiRecorderInstalled?: boolean; __renshiRecorderFlush?: () => void }
  if (g.__renshiRecorderInstalled) return
  g.__renshiRecorderInstalled = true

  const send = (kind: string, text: string, on?: Element | Target | null, replaces?: string) => {
    try {
      const target = on instanceof Element ? locate(on) : (on ?? undefined)
      ;(g[binding] as (payload: string) => void)(JSON.stringify({ kind, text, url: location.href, replaces, target }))
    } catch {
      // Not recording any more: the binding is gone.
    }
  }
  const clean = (s: string | null | undefined, max = 60) => {
    const t = (s ?? '').replace(/\s+/g, ' ').trim()
    return t.length > max ? `${t.slice(0, max - 1)}…` : t
  }
  const BUTTON_TYPES = ['button', 'submit', 'reset', 'image']
  /** Inputs whose change is recorded as "Set … to …" rather than typed text. */
  const SET_TYPES = ['range', 'color', 'date', 'datetime-local', 'month', 'time', 'week']
  const TAG_ROLES: Record<string, string> = {
    BUTTON: 'button',
    SELECT: 'combobox',
    TEXTAREA: 'textbox',
    SUMMARY: 'button',
    OPTION: 'option',
    IMG: 'image'
  }
  const role = (el: Element): string => {
    const explicit = el.getAttribute('role')
    if (explicit) return explicit
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox' || el.type === 'radio') return el.type
      if (BUTTON_TYPES.includes(el.type)) return 'button'
      if (el.type === 'range') return 'slider'
      if (el.type === 'file') return 'file input'
      return el.type === 'search' ? 'searchbox' : 'textbox'
    }
    if (el.tagName === 'A') return el.hasAttribute('href') ? 'link' : ''
    if (/^H[1-6]$/.test(el.tagName)) return 'heading'
    return TAG_ROLES[el.tagName] ?? ''
  }
  const name = (el: Element): string => {
    const aria = clean(el.getAttribute('aria-label'))
    if (aria) return aria
    const by = el.getAttribute('aria-labelledby')
    if (by) {
      const text = clean(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
      if (text) return text
    }
    const labels = (el as HTMLInputElement).labels
    if (labels?.length) {
      const text = clean(labels[0].textContent)
      if (text) return text
    }
    if (el instanceof HTMLInputElement && BUTTON_TYPES.includes(el.type)) return clean(el.value)
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
      const text = clean((el as HTMLElement).innerText ?? el.textContent)
      if (text) return text
    }
    for (const attr of ['placeholder', 'title', 'alt', 'name', 'id']) {
      const value = clean(el.getAttribute(attr))
      if (value) return value
    }
    return ''
  }
  const describe = (el: Element) => {
    const what = role(el) || el.tagName.toLowerCase()
    const label = name(el)
    return label ? `${what} "${label}"` : what
  }
  // How to find the element again: the same selector and locator rules as the element picker (picker.ts).
  type Target = { tag: string; selector: string; locator: string; testId?: string; frameUrl?: string }
  const TEST_IDS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa']
  const testIdOf = (n: Element) => {
    for (const attr of TEST_IDS) {
      const value = n.getAttribute(attr)
      if (value) return { attr, value }
    }
    return null
  }
  const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
  const locate = (el: Element): Target | undefined => {
    try {
      const root = el.getRootNode() as Document | ShadowRoot
      const unique = (selector: string) => {
        try {
          return root.querySelectorAll(selector).length === 1
        } catch {
          return false
        }
      }
      const part = (n: Element): string => {
        const id = testIdOf(n)
        if (id) return `[${id.attr}=${JSON.stringify(id.value)}]`
        // Generated ids (React's ":r1:", numbers) change between renders.
        if (n.id && !/^\d|:/.test(n.id)) return `#${CSS.escape(n.id)}`
        const siblings = n.parentElement ? [...n.parentElement.children].filter((c) => c.localName === n.localName) : []
        return siblings.length > 1 ? `${n.localName}:nth-of-type(${siblings.indexOf(n) + 1})` : n.localName
      }
      const parts: string[] = []
      let selector = ''
      for (let n: Element | null = el; n; n = n.parentElement) {
        parts.unshift(part(n))
        selector = parts.join(' > ')
        if (unique(selector)) break
      }
      const id = testIdOf(el)
      const r = role(el)
      const label = name(el)
      const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
      const locator =
        id?.attr === 'data-testid'
          ? `getByTestId(${quote(id.value)})`
          : r && label && !r.includes(' ')
            ? `getByRole(${quote(r)}, { name: ${quote(label)} })`
            : field && label
              ? `getByLabel(${quote(label)})`
              : `locator(${quote(selector)})`
      return {
        tag: el.localName,
        selector,
        locator,
        testId: id?.value,
        frameUrl: window !== window.top ? location.href : undefined
      }
    } catch {
      return undefined
    }
  }
  /** Fields whose value the user types: recorded as "Type …" when it changed. */
  const isTextField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && !BUTTON_TYPES.includes(el.type) && !['checkbox', 'radio', 'file'].includes(el.type))
  const isEditable = (el: Element | null): el is HTMLElement =>
    isTextField(el) || (el instanceof HTMLElement && el.isContentEditable)
  /** Controls whose change event says it all (Check, Select, Choose files): a click on them adds nothing. */
  const isChoice = (el: Element) =>
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLInputElement && ['checkbox', 'radio', 'file', ...SET_TYPES].includes(el.type))
  const targetOf = (e: Event) => {
    const el = e.composedPath()[0]
    return el instanceof Element ? el : null
  }
  const deepActive = () => {
    let el = document.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    return el
  }
  const INTERACTIVE =
    'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],' +
    '[role=menuitemcheckbox],[role=menuitemradio],[role=option],[role=checkbox],[role=radio],[role=switch],' +
    '[role=combobox],[role=treeitem],[role=gridcell],[onclick],[contenteditable=""],[contenteditable=true],' +
    '[tabindex]:not([tabindex="-1"])'
  const resolve = (e: Event) => {
    const raw = targetOf(e)
    return raw ? (raw.closest(INTERACTIVE) ?? raw) : null
  }

  // Typed values: a field's value when it got focus, or when it was last recorded.
  const baseline = new WeakMap<Element, string>()
  const valueOf = (el: HTMLElement) => (isTextField(el) ? el.value : el.innerText)
  /** Records the field's text if it changed since focus (or since it was last recorded). */
  const commit = (el: HTMLElement) => {
    const value = valueOf(el)
    if (baseline.get(el) === value) return
    baseline.set(el, value)
    if (el instanceof HTMLInputElement && SET_TYPES.includes(el.type)) {
      send('fill', `Set ${describe(el)} to "${clean(value)}"`, el)
      return
    }
    const shown = el instanceof HTMLInputElement && el.type === 'password' ? '••••••' : clean(value, 120)
    send('fill', shown ? `Type "${shown}" into ${describe(el)}` : `Clear ${describe(el)}`, el)
  }
  /** What the user typed in the focused field goes before what they do next. */
  const commitActive = (except?: Element | null) => {
    const el = deepActive()
    if (el && el !== except && isEditable(el) && baseline.has(el)) commit(el)
  }
  {
    const el = deepActive()
    if (isEditable(el)) baseline.set(el, valueOf(el))
  }

  // Clicks. A press is remembered so that a click the page swallows (it moved or
  // replaced the element under the pointer, as many menus and pickers do) is still recorded.
  let pressed: {
    el: Element
    text: string | null
    /** Located at the press: the page may remove the element before the release. */
    target?: Target
    draggable: boolean
    x: number
    y: number
    clicked: boolean
  } | null = null
  /** The element that had focus at the last press: clicking again inside a focused field is not a step. */
  let focusedAtPress: Element | null = null
  const clickText = (el: Element): string | null => {
    // The label clicks its control, which is recorded on its own.
    if (el instanceof HTMLLabelElement && el.control) return null
    if (isChoice(el)) return null
    return `Click ${describe(el)}`
  }
  const onPointerDown = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary) return
    const el = resolve(e)
    focusedAtPress = deepActive()
    commitActive(el)
    pressed =
      el && e.button === 0
        ? { el, text: clickText(el), target: locate(el), draggable: el.matches(INTERACTIVE) && !isEditable(el) && !isChoice(el), x: e.clientX, y: e.clientY, clicked: false }
        : null
  }
  const onClick = (e: MouseEvent) => {
    if (!e.isTrusted) return
    let el = resolve(e)
    if (!el) return
    const press = pressed
    if (press) press.clicked = true
    // Press and release on different elements: the click goes to their common ancestor; name the pressed one.
    if (press && e.detail > 0 && el !== press.el && (el.contains(press.el) || !press.el.isConnected)) el = press.el
    // The second click of a double-click is recorded by dblclick.
    if (e.detail > 1) return
    if (e.detail > 0 && isEditable(el) && el === focusedAtPress) return
    if (press && el === press.el) {
      if (press.text) send('click', press.text, press.target)
      return
    }
    const text = clickText(el)
    if (text) send('click', text, el)
  }
  const onPointerUp = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary || !pressed) return
    const press = pressed
    const { clientX: x, clientY: y } = e
    // The browser dispatches the click (if any) right after pointerup, before this runs.
    setTimeout(() => {
      if (pressed === press) pressed = null
      if (press.clicked) return
      const moved = Math.hypot(x - press.x, y - press.y) >= 10
      if (!moved) {
        if (press.text) send('click', press.text, press.target)
        return
      }
      // Pointer-driven drag and drop (HTML5 drags end in drop instead); text selection is not a step.
      if (!press.draggable || !document.getSelection()?.isCollapsed) return
      const under = document.elementFromPoint(x, y)
      const onto = under ? (under.closest(INTERACTIVE) ?? under) : null
      send('drag', `Drag ${describe(press.el)}${onto && onto !== press.el ? ` onto ${describe(onto)}` : ''}`, press.target)
    }, 0)
  }
  const onDblClick = (e: MouseEvent) => {
    if (!e.isTrusted) return
    const el = resolve(e)
    if (!el || isEditable(el)) return
    const text = clickText(el)
    if (text) send('click', `Double-click ${describe(el)}`, el, text)
  }
  const onContextMenu = (e: MouseEvent) => {
    if (!e.isTrusted) return
    const el = resolve(e)
    // A Control-click opens the menu without a click: it is this right-click, not a click too.
    if (pressed) pressed.clicked = true
    if (el) send('click', `Right-click ${describe(el)}`, el)
  }
  let dragged: Element | null = null
  const onDragStart = (e: DragEvent) => {
    if (e.isTrusted) dragged = resolve(e)
  }
  const onDrop = (e: DragEvent) => {
    if (!e.isTrusted) return
    const el = resolve(e)
    const files = e.dataTransfer?.files.length ?? 0
    if (dragged) send('drag', `Drag ${describe(dragged)}${el ? ` onto ${describe(el)}` : ''}`, dragged)
    else if (files) send('drag', `Drop ${files} file(s)${el ? ` onto ${describe(el)}` : ''}`, el)
    dragged = null
  }

  // Values.
  const onChange = (e: Event) => {
    if (!e.isTrusted) return
    const el = targetOf(e)
    if (el instanceof HTMLSelectElement) {
      const chosen = [...el.selectedOptions].map((o) => clean(o.textContent)).join(', ')
      send('select', `Select "${chosen}" in ${describe(el)}`, el)
    } else if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
      send('check', `${el.checked ? 'Check' : 'Uncheck'} ${describe(el)}`, el)
    } else if (el instanceof HTMLInputElement && el.type === 'file') {
      const files = [...(el.files ?? [])].map((f) => f.name)
      send('fill', `Choose ${files.length === 1 ? `"${clean(files[0])}"` : `${files.length} files`} in ${describe(el)}`, el)
    } else if (isTextField(el)) {
      commit(el)
    }
  }
  const onFocusIn = (e: FocusEvent) => {
    const el = targetOf(e)
    if (isEditable(el)) baseline.set(el, valueOf(el))
  }
  const onFocusOut = (e: FocusEvent) => {
    const el = targetOf(e)
    if (isEditable(el) && baseline.has(el)) commit(el)
  }

  // Keys: Enter, Escape, Tab, shortcuts, and the keys that move through lists and menus.
  const NAV_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.isTrusted || e.repeat) return
    const el = targetOf(e)
    const editable = isEditable(el)
    const shortcut = (e.metaKey || e.ctrlKey || e.altKey) && e.key.length === 1
    const multiline = el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)
    // In a field, arrows move the caret, except where they pick an option (comboboxes).
    const listKeys = !editable || el?.getAttribute('role') === 'combobox' || el?.hasAttribute('aria-activedescendant')
    const record =
      shortcut ||
      e.key === 'Escape' ||
      e.key === 'Tab' ||
      (e.key === 'Enter' && !multiline) ||
      (NAV_KEYS.includes(e.key) && listKeys) ||
      ((e.key === 'Backspace' || e.key === 'Delete') && !editable)
    if (!record) return
    // Typing then pasting is recorded by the typed value.
    if (shortcut && editable && ['v', 'x', 'z', 'a', 'c'].includes(e.key.toLowerCase())) return
    const combo = [
      e.metaKey && 'Meta',
      e.ctrlKey && 'Control',
      e.altKey && 'Alt',
      e.shiftKey && (shortcut || e.key.length > 1) && 'Shift',
      e.key.length === 1 ? e.key.toUpperCase() : e.key
    ]
      .filter(Boolean)
      .join('+')
    // Enter submits and Tab leaves the field: what was typed comes first.
    if (editable) commitActive()
    const inPage = el && el !== document.body && el !== document.documentElement
    send('key', `Press ${combo}${inPage ? ` in ${describe(el)}` : ''}`, inPage ? el : null)
  }

  /** Called when the recording stops, so text still being typed is kept. */
  g.__renshiRecorderFlush = () => commitActive()

  const capture = { capture: true }
  window.addEventListener('pointerdown', onPointerDown, capture)
  window.addEventListener('pointerup', onPointerUp, capture)
  window.addEventListener('pointercancel', () => (pressed = null), capture)
  window.addEventListener('click', onClick, capture)
  window.addEventListener('dblclick', onDblClick, capture)
  window.addEventListener('contextmenu', onContextMenu, capture)
  window.addEventListener('dragstart', onDragStart, capture)
  window.addEventListener('drop', onDrop, capture)
  window.addEventListener('change', onChange, capture)
  window.addEventListener('focusin', onFocusIn, capture)
  window.addEventListener('focusout', onFocusOut, capture)
  window.addEventListener('keydown', onKeyDown, capture)
}

const SCRIPT = `(${pageRecorder.toString()})(${JSON.stringify(BINDING)})`

const clip = (s: string, max = 300) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

/** Keeps only the expected string fields of a target the page sent, clipped. */
function sanitizeTarget(raw: StepTarget): StepTarget | undefined {
  const str = (v: unknown, max: number) => (typeof v === 'string' && v ? clip(v, max) : undefined)
  const tag = str(raw.tag, 40)
  const selector = str(raw.selector, 500)
  const locator = str(raw.locator, 500)
  if (!tag || !selector || !locator) return undefined
  return { tag, selector, locator, testId: str(raw.testId, 200), frameUrl: str(raw.frameUrl, 500) }
}

/** A value the page logged, as CDP describes it. */
interface RemoteValue {
  value?: unknown
  description?: string
  unserializableValue?: string
  type?: string
}

/**
 * The fields of the CDP events the recorder reads. Each event carries only its own (Electron hands them over untyped):
 * this is a view for reading them, never a promise that all are there.
 */
interface CdpEventParams {
  name: string
  payload: string
  context: { name: string; id: number }
  executionContextId: number
  sessionId: string
  targetInfo: { type: string }
  data: string
  metadata: ScreencastArea
  frame: { parentId?: string; url: string }
  url: string
  type: string
  timestamp: number
  args: RemoteValue[]
  exceptionDetails: { exception?: { description?: string }; text: string }
  requestId: string
  request: { method: string; url: string }
  response: { status: number; url: string; statusText?: string }
  canceled?: boolean
  errorText: string
}

function remoteValue(arg: RemoteValue): string {
  if (arg?.value !== undefined) return typeof arg.value === 'string' ? arg.value : JSON.stringify(arg.value)
  return arg?.description ?? arg?.unserializableValue ?? arg?.type ?? ''
}

/** Waits for the recorded pages' last binding calls to arrive. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 50))

interface FrameTree {
  frame: { id: string }
  childFrames?: FrameTree[]
}

/**
 * Records one browser view over CDP: user steps (from a listener in an
 * isolated world of every frame, cross-origin iframes included), navigations,
 * console errors, uncaught exceptions and failed requests, plus a screenshot
 * after each step. Screencast frames go to `onFrame`; the app's renderer turns
 * them into the video.
 */
export class BrowserRecorder {
  readonly id = randomUUID()
  readonly startedAt = Date.now()
  readonly dir: string
  private steps: RecordingStep[] = []
  private issues: RecordingIssue[] = []
  private startUrl: string
  private scriptId: string | null = null
  private requests = new Map<string, { method: string; url: string }>()
  private lastFrame: Buffer | null = null
  /** Bumped on every screencast frame, so unchanged frames are not saved twice. */
  private frameSeq = 0
  private saved: { seq: number; file: string } | null = null
  private frameCount = 0
  private frameTimers = new Map<RecordingStep, NodeJS.Timeout>()
  /** A key pressed several times in a row is one step: "Press ArrowDown in listbox ×3". */
  private keyRepeat: { step: RecordingStep; text: string; count: number } | null = null
  /**
   * Targets this recording auto-attached under the page (cross-origin iframes, workers) and under those, as CDP
   * sessions. Never another client's: the agent's browser attaches the page itself on the same debugger.
   */
  private childSessions = new Set<string>()
  /** The recorder's isolated worlds, by CDP session ('' = the page). */
  private worlds = new Map<string, Set<number>>()
  private stopped = false
  /** Taken at `start`, released at `stop` or `abort`. */
  private lease: CdpLease | null = null
  /** The video's chunks are appended to `video.part` one after the other, off the main thread. */
  private videoWrites: Promise<void> = Promise.resolve()
  /** The first bytes of the video, which tell MP4 from WebM when the encoder is gone at stop. */
  private videoHead: Buffer | null = null
  /** What the last screencast frame shows, to place the pointer on it. */
  private area: ScreencastArea | null = null
  /** The mouse's last place in the view (null: it left), and the pointer's throttle. */
  private mouse: { x: number; y: number } | null = null
  private pointerSentAt = -Infinity
  private pointerTimer: NodeJS.Timeout | null = null

  constructor(
    private wc: RecordedPage,
    /** A lease on the page's debugger. */
    private openLease: () => CdpLease,
    /** A new, empty folder for the recording: <session files folder>/recordings/<time>-<id>. */
    folder: (id: string, startedAt: number) => string,
    private onFrame: (jpeg: Buffer) => void,
    /** Called whenever the step or issue count changes. */
    private onProgress: () => void,
    /** Where the mouse pointer is on the frames, throttled (the renderer draws it on the video). */
    private onPointer: (at: RecordingPointer) => void = () => {}
  ) {
    this.dir = folder(this.id, this.startedAt)
    mkdirSync(join(this.dir, 'frames'), { recursive: true })
    this.startUrl = wc.getURL()
  }

  get progress() {
    return { startedAt: this.startedAt, steps: this.steps.length, issues: this.issues.length }
  }

  private cdp<T = unknown>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T> {
    if (!this.lease) return Promise.reject(new Error('This recording has not started.'))
    return this.lease.send<T>(method, params, sessionId)
  }

  async start() {
    if (this.lease || this.stopped) throw new Error('This recording has already started.')
    this.lease = this.openLease()
    this.lease.onEvent(this.onMessage)
    this.wc.on('before-mouse-event', this.onMouse)
    await Promise.all([this.cdp('Page.enable'), this.cdp('Network.enable')])
    this.scriptId = await this.instrument()
    await this.cdp('Page.startScreencast', { format: 'jpeg', quality: 75, maxWidth: 1920, maxHeight: 1920, everyNthFrame: 1 })
  }

  /**
   * Installs the step listener in a page or cross-origin iframe target: in its
   * future documents, in the frames it already has, and in the cross-origin
   * iframes it opens. Returns the id of the script added to new documents.
   */
  private async instrument(sessionId?: string): Promise<string> {
    if (sessionId) await this.cdp('Page.enable', undefined, sessionId)
    await this.cdp('Runtime.enable', undefined, sessionId)
    await this.cdp('Runtime.addBinding', { name: BINDING, executionContextName: WORLD }, sessionId)
    const added = await this.cdp<{ identifier: string }>(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: SCRIPT, worldName: WORLD },
      sessionId
    )
    // The documents already loaded predate the script above.
    const { frameTree } = await this.cdp<{ frameTree: FrameTree }>('Page.getFrameTree', undefined, sessionId)
    const frames: string[] = []
    const walk = (tree: FrameTree) => {
      frames.push(tree.frame.id)
      tree.childFrames?.forEach(walk)
    }
    walk(frameTree)
    await Promise.all(
      frames.map(async (frameId) => {
        try {
          const world = await this.cdp<{ executionContextId: number }>('Page.createIsolatedWorld', { frameId, worldName: WORLD }, sessionId)
          await this.cdp('Runtime.evaluate', { expression: SCRIPT, contextId: world.executionContextId }, sessionId)
        } catch {
          // A frame that went away, or one rendered by another process (attached below).
        }
      })
    )
    await this.cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId)
    return added.identifier
  }

  private onMessage = (method: string, params: CdpEventParams, sessionId?: string) => {
    if (this.stopped) return
    // Another client's session (the agent's own page session and its frames) is none of the recording's business.
    if (sessionId && !this.childSessions.has(sessionId)) return
    // Messages of a cross-origin iframe only matter for its steps and worlds.
    switch (method) {
      case 'Runtime.bindingCalled': {
        if (params.name !== BINDING) break
        try {
          const step = JSON.parse(params.payload) as {
            kind: RecordingStepKind
            text: string
            url: string
            replaces?: string
            target?: StepTarget
          }
          this.addStep(step.kind, step.text, step.url, step.replaces, step.target)
        } catch {
          /* malformed payload */
        }
        return
      }
      case 'Runtime.executionContextCreated': {
        if (params.context.name !== WORLD) break
        const key = sessionId ?? ''
        if (!this.worlds.has(key)) this.worlds.set(key, new Set())
        this.worlds.get(key)!.add(params.context.id)
        return
      }
      case 'Runtime.executionContextDestroyed':
        this.worlds.get(sessionId ?? '')?.delete(params.executionContextId)
        return
      case 'Runtime.executionContextsCleared':
        this.worlds.delete(sessionId ?? '')
        return
      case 'Target.attachedToTarget': {
        // A page attaching itself is another client's session (the agent's), never one the recording auto-attached.
        if (params.targetInfo.type === 'page') return
        // Workers attach too; only iframes have steps. All are detached at the end.
        const child: string = params.sessionId
        this.childSessions.add(child)
        if (params.targetInfo.type === 'iframe') void this.instrument(child).catch(() => {})
        return
      }
      case 'Target.detachedFromTarget':
        if (!this.childSessions.has(params.sessionId)) return
        this.childSessions.delete(params.sessionId)
        this.worlds.delete(params.sessionId)
        return
    }
    if (sessionId) return
    switch (method) {
      case 'Page.screencastFrame': {
        void this.cdp('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {})
        const jpeg = Buffer.from(params.data, 'base64')
        this.lastFrame = jpeg
        this.frameSeq++
        this.onFrame(jpeg)
        this.frameArea(params.metadata)
        break
      }
      case 'Page.frameNavigated':
        if (!params.frame.parentId) this.addNavigation(params.frame.url)
        break
      case 'Page.navigatedWithinDocument':
        this.addNavigation(params.url)
        break
      case 'Runtime.consoleAPICalled':
        // Runtime.enable replays older messages; keep only this recording's.
        if (params.type === 'error' && params.timestamp >= this.startedAt) {
          this.addIssue('console', `Console error: ${params.args.map(remoteValue).join(' ')}`)
        }
        break
      case 'Runtime.exceptionThrown': {
        if (params.timestamp < this.startedAt) break
        const details = params.exceptionDetails
        this.addIssue('exception', `Uncaught ${details.exception?.description ?? details.text}`)
        break
      }
      case 'Network.requestWillBeSent':
        if (this.requests.size > 2000) this.requests.clear()
        this.requests.set(params.requestId, { method: params.request.method, url: params.request.url })
        break
      case 'Network.responseReceived': {
        const { status, url } = params.response
        if (status >= 400 && !url.endsWith('/favicon.ico')) {
          const method = this.requests.get(params.requestId)?.method ?? 'GET'
          this.addIssue('network', `${method} ${url} → ${status} ${params.response.statusText ?? ''}`.trim())
        }
        break
      }
      case 'Network.loadingFailed': {
        const request = this.requests.get(params.requestId)
        this.requests.delete(params.requestId)
        if (request && !params.canceled && params.errorText !== 'net::ERR_ABORTED') {
          this.addIssue('network', `${request.method} ${request.url} failed: ${params.errorText}`)
        }
        break
      }
      case 'Network.loadingFinished':
        this.requests.delete(params.requestId)
        break
    }
  }

  private onMouse: MouseListener = (_event, mouse) => {
    if (this.stopped) return
    this.mouse = mouse.type === 'mouseLeave' ? null : { x: mouse.x, y: mouse.y }
    this.schedulePointer()
  }

  /** A frame showing another area of the view (resized, another viewport) moves the pointer on it. */
  private frameArea(area: ScreencastArea | undefined) {
    if (!area) return
    const before = this.area
    this.area = { deviceWidth: area.deviceWidth, deviceHeight: area.deviceHeight, offsetTop: area.offsetTop }
    if (!before || before.deviceWidth !== area.deviceWidth || before.deviceHeight !== area.deviceHeight || before.offsetTop !== area.offsetTop) {
      this.schedulePointer()
    }
  }

  /** Sends the pointer's place now, or once `POINTER_MS` has passed since the last one (then the newest place). */
  private schedulePointer() {
    if (this.pointerTimer) return
    const wait = this.pointerSentAt + POINTER_MS - Date.now()
    if (wait <= 0) return this.sendPointer()
    this.pointerTimer = setTimeout(() => {
      this.pointerTimer = null
      this.sendPointer()
    }, wait)
  }

  private sendPointer() {
    if (this.stopped || !this.area) return
    this.pointerSentAt = Date.now()
    this.onPointer(this.mouse && pointerInFrame(this.mouse, this.area))
  }

  /** Stops following the mouse. */
  private unwatchMouse() {
    if (this.pointerTimer) clearTimeout(this.pointerTimer)
    this.pointerTimer = null
    if (!this.wc.isDestroyed()) this.wc.off('before-mouse-event', this.onMouse)
  }

  private addNavigation(url: string) {
    if (!url || url === 'about:blank') return
    const last = this.steps[this.steps.length - 1]
    if (last?.kind === 'navigate' && last.url === url) return
    if (!last && url === this.startUrl) return
    this.addStep('navigate', `Go to ${url}`, url)
  }

  private addStep(kind: RecordingStepKind, text: string, url: string, replaces?: string, target?: StepTarget) {
    const at = Date.now() - this.startedAt
    let last = this.steps[this.steps.length - 1]
    // One input can reach us twice (for example from two worlds); drop the echo.
    if (last && last.text === text && at - last.at < 100) return
    // A double-click replaces the click recorded for its first press.
    if (replaces && last?.text === replaces && at - last.at < 1000) {
      this.dropLastStep()
      last = this.steps[this.steps.length - 1]
    }
    if (kind === 'key' && this.keyRepeat && this.keyRepeat.step === last && this.keyRepeat.text === text && at - last.at < 3000) {
      last.text = clip(`${text} ×${++this.keyRepeat.count}`, 200)
      last.at = at
      this.onProgress()
      return
    }
    if (this.steps.length >= MAX_STEPS) return
    const step: RecordingStep = { at, kind, text: clip(text, 200), url }
    if (target) step.target = sanitizeTarget(target)
    this.steps.push(step)
    this.keyRepeat = kind === 'key' ? { step, text, count: 1 } : null
    const timer = setTimeout(() => {
      this.frameTimers.delete(step)
      const index = this.steps.indexOf(step)
      if (index >= 0) step.frame = this.saveFrame(`${String(index + 1).padStart(2, '0')}.jpg`)
    }, FRAME_DELAY_MS)
    this.frameTimers.set(step, timer)
    this.onProgress()
  }

  private dropLastStep() {
    const step = this.steps.pop()
    if (!step) return
    clearTimeout(this.frameTimers.get(step))
    this.frameTimers.delete(step)
    if (this.keyRepeat?.step === step) this.keyRepeat = null
  }

  private addIssue(kind: RecordingIssue['kind'], text: string) {
    if (this.issues.length >= MAX_ISSUES) return
    this.issues.push({ at: Date.now() - this.startedAt, kind, text: clip(text), url: this.wc.isDestroyed() ? '' : this.wc.getURL() })
    this.onProgress()
  }

  /** Writes the latest screencast frame, reusing the previous file when nothing changed. */
  private saveFrame(file: string): string | undefined {
    if (!this.lastFrame) return undefined
    if (this.saved?.seq === this.frameSeq) return this.saved.file
    if (this.frameCount >= MAX_FRAMES) return undefined
    const rel = `frames/${file}`
    writeFileSync(join(this.dir, rel), this.lastFrame)
    this.frameCount++
    this.saved = { seq: this.frameSeq, file: rel }
    return rel
  }

  /** Records what is still being typed in a focused field, in every frame. */
  private async flush() {
    const calls = [...this.worlds].flatMap(([session, contexts]) =>
      [...contexts].map((contextId) =>
        this.cdp('Runtime.evaluate', { expression: 'globalThis.__renshiRecorderFlush?.()', contextId }, session || undefined).catch(() => {})
      )
    )
    if (!calls.length) return
    await Promise.all(calls)
    await settle()
  }

  /** Detaches from the page: screencast, listeners' binding and scripts, iframe sessions. */
  private async detach() {
    const quiet = (p: Promise<unknown>) => p.catch(() => {})
    await quiet(this.cdp('Page.stopScreencast'))
    await quiet(this.cdp('Target.setAutoAttach', { autoAttach: false, waitForDebuggerOnStart: false }))
    await Promise.all([...this.childSessions].map((sessionId) => quiet(this.cdp('Target.detachFromTarget', { sessionId }))))
    this.childSessions.clear()
    if (this.scriptId) await quiet(this.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.scriptId }))
    await quiet(this.cdp('Runtime.removeBinding', { name: BINDING }))
    await Promise.all([quiet(this.cdp('Network.disable')), quiet(this.cdp('Runtime.disable')), quiet(this.cdp('Page.disable'))])
  }

  private get videoPart() {
    return join(this.dir, 'video.part')
  }

  /** Appends the next piece of the video the renderer encodes; resolves once it is on disk. */
  appendVideo(chunk: Uint8Array): Promise<void> {
    if (this.stopped) return Promise.reject(new Error('This recording has ended.'))
    this.videoHead ??= Buffer.from(chunk.subarray(0, 16))
    const write = this.videoWrites.then(() => appendFile(this.videoPart, chunk))
    this.videoWrites = write.catch((err: unknown) => console.warn('Recording video chunk not written:', errorMessage(err)))
    return write
  }

  /**
   * Stops capturing and writes recording.json, and the video: the chunks streamed to `video.part` (kept even when the
   * encoder is gone, `video` null), or the whole file an installed app gives in `video.data`.
   */
  async stop(video: { data?: Uint8Array; ext: string } | null): Promise<Recording> {
    await this.videoWrites
    const lease = this.lease
    const attached = !this.wc.isDestroyed() && !!lease?.attached
    if (attached) await this.flush()
    this.stopped = true
    this.unwatchMouse()
    if (attached) await this.detach()
    lease?.release()
    // Steps from the last moments get the final picture.
    for (const timer of this.frameTimers.values()) clearTimeout(timer)
    this.frameTimers.clear()
    this.steps.forEach((step, i) => {
      if (!step.frame) step.frame = this.saveFrame(`${String(i + 1).padStart(2, '0')}.jpg`)
    })

    const recording: Recording = {
      kind: 'recording',
      id: this.id,
      dir: this.dir,
      createdAt: this.startedAt,
      startedAt: this.startedAt,
      durationMs: Date.now() - this.startedAt,
      startUrl: this.startUrl,
      steps: this.steps,
      issues: this.issues
    }
    const ext = (e: string | undefined) => (e === 'webm' ? 'webm' : 'mp4')
    const streamed = (await stat(this.videoPart).catch(() => null))?.size ?? 0
    if (video?.data?.byteLength) {
      recording.video = `video.${ext(video.ext)}`
      await writeFile(join(this.dir, recording.video), video.data)
    } else if (streamed) {
      recording.video = `video.${ext(video?.ext ?? sniffVideo(this.videoHead))}`
      await rename(this.videoPart, join(this.dir, recording.video))
    }
    await rm(this.videoPart, { force: true })
    writeFileSync(join(this.dir, 'recording.json'), JSON.stringify(recording, null, 2))
    return recording
  }

  /**
   * Stops without keeping anything (a failed start, the view closed or the session went away): its folder goes too,
   * since it becomes a capture only at `stop` and nothing else would ever sweep it.
   */
  abort() {
    if (this.stopped) return
    this.stopped = true
    this.unwatchMouse()
    for (const timer of this.frameTimers.values()) clearTimeout(timer)
    this.frameTimers.clear()
    const lease = this.lease
    if (lease && !this.wc.isDestroyed() && lease.attached) void this.detach().finally(() => lease.release())
    else lease?.release()
    // Frames are written synchronously and the timers are cleared: nothing writes here after this.
    try {
      rmSync(this.dir, { recursive: true, force: true })
    } catch (err) {
      console.warn('Recording folder not removed:', errorMessage(err))
    }
  }
}

/** MP4 or WebM from a video's first bytes: an MP4 opens with an `ftyp` box, a WebM with the EBML magic number. */
function sniffVideo(head: Buffer | null): 'mp4' | 'webm' {
  return head && head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3 ? 'webm' : 'mp4'
}

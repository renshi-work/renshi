import type { FrameInput, ResultFailure, ResultOutcome, ResultPage, ResultTool } from '../shared'
import type { ResultBridge } from './bridge'
import { pageContext, windowLook } from './page-context'
import { Presses } from './presses'
import { pageRequests, type ResultActions } from './requests'

/**
 * One page's iframe, made by hand rather than by React: it must outlive the component by the moment its page has to
 * close (`close`). Everything it may do is set here, before it loads.
 */

/** Never `allow-popups`, `allow-modals`, `allow-downloads` or `allow-top-navigation…`. `allow-same-origin` is its own origin, not Renshi's. */
const SANDBOX = 'allow-scripts allow-same-origin allow-forms'

export interface PageFrameOptions {
  page: ResultPage
  /** The iframe's name for a screen reader. */
  title: string
  input: Record<string, unknown>
  /** The chat's answers, read at each request. */
  actions(): ResultActions
  tools(): readonly ResultTool[]
  onReady(): void
  onHeight(height: number): void
  onFailed(reason: ResultFailure): void
  /** Escape was pressed in the page. */
  onEscape(): void
}

const originOf = (url: string) => url.slice(0, url.indexOf('/', url.indexOf('://') + 3))

export class PageFrame {
  readonly element = document.createElement('iframe')
  private bridge?: ResultBridge
  private presses = new Presses()
  private loads = 0
  private outcome?: ResultOutcome
  private ended = false

  constructor(private options: PageFrameOptions) {
    const { element } = this
    element.setAttribute('sandbox', SANDBOX)
    element.setAttribute('allow', '')
    // Its storage goes with the window's document, and no request of its carries a cookie.
    element.setAttribute('credentialless', '')
    element.referrerPolicy = 'no-referrer'
    element.title = options.title
    element.className = 'block size-full border-0'
    element.style.colorScheme = windowLook().dark ? 'dark' : 'light'
    element.addEventListener('load', () => {
      // An iframe put in the document without an address loads `about:blank` first. After its page, nothing else may load:
      // main refuses that, so a second one is Chromium's error page.
      if (element.getAttribute('src') && ++this.loads > 1) this.fail('replaced')
    })
  }

  /** Loads the page: the iframe must be in the document. */
  async start() {
    const { page, input, actions, tools, onReady, onHeight } = this.options
    const { ResultBridge } = await import('./bridge')
    const target = this.element.contentWindow
    if (this.ended || !target) return
    const { onOpenLink, onCallTool, onReadResource, onDraft } = actions()
    this.bridge = new ResultBridge({
      target,
      origin: originOf(page.url),
      context: this.context(),
      offers: { links: !!onOpenLink, drafts: !!onDraft, tools: !!onCallTool, resources: !!onReadResource },
      // Nothing more is done for a page that is closing.
      requests: pageRequests({ presses: this.presses, actions: () => (this.ended ? {} : actions()), tools }),
      input,
      onReady,
      onHeight: (height) => !this.ended && onHeight(height),
      onFailed: (reason) => this.fail(reason)
    })
    await this.bridge.connect()
    if (this.outcome) this.bridge.end(this.outcome)
    this.element.src = page.url
  }

  /** How the call ended; may come long after the page is shown. */
  end(outcome: ResultOutcome) {
    this.outcome = outcome
    this.bridge?.end(outcome)
  }

  /** The theme or the width changed. */
  refresh() {
    this.element.style.colorScheme = windowLook().dark ? 'dark' : 'light'
    this.bridge?.update(this.context())
  }

  /** A press or key main saw: this frame's when the pointer is on it, or the keyboard in its page. */
  heard(input: FrameInput) {
    if ('x' in input) {
      // What is over the frame (a menu, a dialog) is hit instead of it.
      if (document.elementFromPoint(input.x, input.y) !== this.element) return
      if (input.kind === 'press') this.presses.press(true)
      else this.presses.release()
    } else if (input.url === this.options.page.url) {
      if (input.kind === 'key') this.presses.press()
      else this.options.onEscape()
    }
  }

  /** The page cannot be shown: said once, and nothing more is heard of it. */
  fail(reason: ResultFailure) {
    if (this.ended) return
    this.ended = true
    this.bridge?.drop()
    this.element.remove()
    this.options.onFailed(reason)
  }

  /**
   * The frame's place is going: the page is told, out of sight, and has half a second to close. `moveBefore` keeps its
   * document; called while the frame is still in the window's.
   */
  close() {
    if (this.ended) return
    this.ended = true
    const { element, bridge } = this
    if (!bridge || !element.isConnected) return this.drop()
    ;(closing() as HTMLElement & { moveBefore(node: Node, before: Node | null): void }).moveBefore(element, null)
    bridge.close().then(
      () => element.remove(),
      () => element.remove()
    )
  }

  private drop() {
    this.bridge?.drop()
    this.element.remove()
  }

  private context() {
    return pageContext(windowLook(), Math.round(this.element.getBoundingClientRect().width), navigator.language)
  }
}

let holder: HTMLDivElement | undefined

/** Where closing frames wait: unseen, out of the tab order and the accessibility tree. */
function closing(): HTMLDivElement {
  if (holder?.isConnected) return holder
  holder = document.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.inert = true
  // Not an overlay: a session browser stays (use-overlay-open.ts).
  holder.setAttribute('data-overlay-ignore', '')
  holder.style.cssText = 'position: fixed; left: 0; top: 0; width: 0; height: 0; overflow: hidden; pointer-events: none'
  document.body.append(holder)
  return holder
}

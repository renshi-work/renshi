import type { Input, WebContents } from 'electron'
import type { ElementRef } from '../shared'
import type { CdpLease } from './recorder'

/** What React and Vue development builds leave on a DOM node (read in the page by `describeElement`). */
interface ComponentType {
  displayName?: string
  name?: string
  render?: ComponentType
  type?: ComponentType
  __name?: string
  __file?: string
}
interface Fiber {
  type?: ComponentType | string
  return?: Fiber
  _debugSource?: { fileName?: string; lineNumber?: number }
}
interface VueInstance {
  type?: ComponentType
  parent?: VueInstance
}

/** Chromium's own inspect highlight (the DevTools one), shown while the user picks. */
const HIGHLIGHT = {
  showInfo: true,
  showAccessibilityInfo: true,
  contentColor: { r: 111, g: 168, b: 220, a: 0.45 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.4 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.4 },
  borderColor: { r: 59, g: 130, b: 246, a: 0.9 }
}

/**
 * Runs on the picked element (`this`) in the page and describes it the way a
 * test or a developer would look it up: role and name, a unique CSS selector,
 * a Playwright locator, and the React/Vue components that render it.
 */
function describeElement(this: Element) {
  const describe = (el: Element): ElementRef => {
    const clean = (s: string | null | undefined, max = 80) => {
      const t = (s ?? '').replace(/\s+/g, ' ').trim()
      return t.length > max ? `${t.slice(0, max - 1)}…` : t
    }
    const BUTTON_TYPES = ['button', 'submit', 'reset', 'image']
    const TAG_ROLES: Record<string, string> = {
      BUTTON: 'button',
      SELECT: 'combobox',
      TEXTAREA: 'textbox',
      SUMMARY: 'button',
      OPTION: 'option',
      IMG: 'img',
      NAV: 'navigation',
      MAIN: 'main',
      DIALOG: 'dialog',
      FORM: 'form',
      TABLE: 'table',
      UL: 'list',
      OL: 'list',
      LI: 'listitem',
      H1: 'heading',
      H2: 'heading',
      H3: 'heading',
      H4: 'heading',
      H5: 'heading',
      H6: 'heading'
    }
    const role = (): string => {
      const explicit = el.getAttribute('role')
      if (explicit) return explicit.split(/\s+/)[0]
      if (el instanceof HTMLInputElement) {
        if (el.type === 'checkbox' || el.type === 'radio') return el.type
        if (BUTTON_TYPES.includes(el.type)) return 'button'
        return el.type === 'range' ? 'slider' : 'textbox'
      }
      if (el.tagName === 'A') return el.hasAttribute('href') ? 'link' : ''
      return TAG_ROLES[el.tagName] ?? ''
    }
    const r = role()
    const isField = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
    // Text content only names elements that take their name from it; a container's text is not its name.
    const NAMED_BY_TEXT = ['button', 'link', 'heading', 'tab', 'menuitem', 'option', 'checkbox', 'radio', 'switch', 'listitem', 'cell']
    const accessibleName = (): string => {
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
      if (!isField && NAMED_BY_TEXT.includes(r)) {
        const text = clean((el as HTMLElement).innerText ?? el.textContent)
        if (text) return text
      }
      for (const attr of ['alt', 'title', 'placeholder']) {
        const value = clean(el.getAttribute(attr))
        if (value) return value
      }
      return ''
    }
    const name = accessibleName()

    const TEST_IDS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa']
    const testId = (n: Element) => {
      for (const attr of TEST_IDS) {
        const value = n.getAttribute(attr)
        if (value) return { attr, value }
      }
      return null
    }
    const root = el.getRootNode() as Document | ShadowRoot
    const unique = (selector: string) => {
      try {
        return root.querySelectorAll(selector).length === 1
      } catch {
        return false
      }
    }
    const step = (n: Element): string => {
      const id = testId(n)
      if (id) return `[${id.attr}=${JSON.stringify(id.value)}]`
      // Generated ids (React's ":r1:", numbers) change between renders.
      if (n.id && !/^\d|:/.test(n.id)) return `#${CSS.escape(n.id)}`
      let part = n.localName
      const siblings = n.parentElement ? [...n.parentElement.children].filter((c) => c.localName === n.localName) : []
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(n) + 1})`
      return part
    }
    const selector = (() => {
      const parts: string[] = []
      for (let n: Element | null = el; n; n = n.parentElement) {
        parts.unshift(step(n))
        const candidate = parts.join(' > ')
        if (unique(candidate)) return candidate
      }
      return parts.join(' > ')
    })()

    const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
    const id = testId(el)
    const locator =
      id?.attr === 'data-testid'
        ? `getByTestId(${quote(id.value)})`
        : r && name
          ? `getByRole(${quote(r)}, { name: ${quote(name)} })`
          : isField && name
            ? `getByLabel(${quote(name)})`
            : `locator(${quote(selector)})`

    // Development builds of React and Vue leave their component tree on the DOM node.
    const components: string[] = []
    let source: string | undefined
    const fiberKey = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
    if (fiberKey) {
      for (let fiber = (el as unknown as Record<string, Fiber | undefined>)[fiberKey]; fiber && components.length < 6; fiber = fiber.return) {
        const type = fiber.type
        if (!type || typeof type === 'string') continue
        const label = type.displayName || type.name || type.render?.displayName || type.render?.name || type.type?.displayName || type.type?.name
        // Production builds minify names to one or two letters, which say nothing.
        if (!label || label.length <= 2 || components[components.length - 1] === label) continue
        components.push(label)
        const src = fiber._debugSource
        if (!source && src?.fileName) source = `${src.fileName}:${src.lineNumber}`
      }
    }
    for (let vue = (el as unknown as { __vueParentComponent?: VueInstance }).__vueParentComponent; vue && components.length < 6; vue = vue.parent) {
      const label = vue.type?.name || vue.type?.__name
      if (label && label.length > 2) components.push(label)
      if (!source && vue.type?.__file) source = vue.type.__file
    }

    const rect = el.getBoundingClientRect()
    const html = el.outerHTML
    const result: ElementRef = {
      description: name ? `${r || el.localName} "${name}"` : r || el.localName,
      tag: el.localName,
      selector,
      locator,
      text: clean((el as HTMLElement).innerText ?? el.textContent, 200) || undefined,
      html: html.length > 1500 ? `${html.slice(0, 1499)}…` : html,
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      components: components.length ? components : undefined,
      source,
      frameUrl: window !== window.top ? location.href : undefined
    }
    return result
  }
  return describe(this)
}

/** Draws an outline around the element so it shows on the screenshot. */
function outlineElement(this: Element) {
  const r = this.getBoundingClientRect()
  const box = this.ownerDocument.createElement('div')
  box.setAttribute('data-renshi-outline', '')
  box.style.cssText = [
    'position:fixed',
    `left:${r.left - 3}px`,
    `top:${r.top - 3}px`,
    `width:${r.width + 6}px`,
    `height:${r.height + 6}px`,
    'border:3px solid #f43f5e',
    'border-radius:4px',
    'background:rgba(244,63,94,0.08)',
    'box-sizing:border-box',
    'pointer-events:none',
    'z-index:2147483647'
  ].join(';')
  this.ownerDocument.documentElement.appendChild(box)
}

function removeOutline(this: Element) {
  for (const box of this.ownerDocument.querySelectorAll('[data-renshi-outline]')) box.remove()
}

/**
 * Lets the user point at an element using Chromium's inspect mode: the page
 * shows the DevTools highlight under the mouse and the click goes to us, not
 * to the page. Escape cancels. It works on a lease of the page's debugger, which its owner holds from the pick to the
 * outlined screenshot (the node ids stay those of one session).
 */
export class ElementPicker {
  private finish: ((backendNodeId: number | null) => void) | null = null

  constructor(
    private wc: WebContents,
    private lease: CdpLease
  ) {}

  private cdp<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    return this.lease.send<T>(method, params)
  }

  get active() {
    return !!this.finish
  }

  /** Resolves with the picked node, or null when the user cancelled. */
  async pick(): Promise<number | null> {
    if (this.finish) throw new Error('Already picking an element.')
    const picked = new Promise<number | null>((resolve) => (this.finish = resolve))
    const stopListening = this.lease.onEvent(this.onMessage)
    this.wc.on('before-input-event', this.onInput)
    try {
      await this.cdp('DOM.enable')
      await this.cdp('Overlay.enable')
      await this.cdp('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: HIGHLIGHT })
      return await picked
    } catch (err) {
      this.cancel()
      throw err
    } finally {
      this.finish = null
      stopListening()
      this.wc.removeListener('before-input-event', this.onInput)
      if (!this.wc.isDestroyed()) {
        const quiet = (p: Promise<unknown>) => p.catch(() => {})
        await quiet(this.cdp('Overlay.setInspectMode', { mode: 'none', highlightConfig: {} }))
        await quiet(this.cdp('Overlay.hideHighlight'))
        await quiet(this.cdp('Overlay.disable'))
      }
    }
  }

  cancel() {
    this.finish?.(null)
  }

  private onMessage = (method: string, params: { backendNodeId: number }, sessionId?: string) => {
    if (sessionId) return
    if (method === 'Overlay.inspectNodeRequested') this.finish?.(params.backendNodeId)
    else if (method === 'Overlay.inspectModeCanceled') this.cancel()
  }

  private onInput = (event: Electron.Event, input: Input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault()
      this.cancel()
    }
  }

  private async call<T>(backendNodeId: number, fn: (this: Element) => T): Promise<T> {
    const { object } = await this.cdp<{ object: { objectId: string } }>('DOM.resolveNode', { backendNodeId })
    try {
      const res = await this.cdp<{ result: { value: T }; exceptionDetails?: { text: string } }>('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: fn.toString(),
        returnByValue: true
      })
      if (res.exceptionDetails) throw new Error(`Could not read the element: ${res.exceptionDetails.text}`)
      return res.result.value
    } finally {
      void this.cdp('Runtime.releaseObject', { objectId: object.objectId }).catch(() => {})
    }
  }

  /** The element at (x, y) of the page's viewport, in CSS pixels. */
  async nodeAt(x: number, y: number): Promise<number | null> {
    await this.cdp('DOM.enable')
    const { backendNodeId } = await this.cdp<{ backendNodeId?: number }>('DOM.getNodeForLocation', { x, y, ignorePointerEventsNone: true })
    if (!backendNodeId) return null
    // A hit on text is its element.
    const { object } = await this.cdp<{ object: { objectId: string } }>('DOM.resolveNode', { backendNodeId })
    try {
      const { result } = await this.cdp<{ result: { objectId?: string } }>('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: 'function () { return this.nodeType === 1 ? this : this.parentElement }'
      })
      if (!result.objectId) return null
      const { node } = await this.cdp<{ node: { backendNodeId: number } }>('DOM.describeNode', { objectId: result.objectId })
      void this.cdp('Runtime.releaseObject', { objectId: result.objectId }).catch(() => {})
      return node.backendNodeId
    } finally {
      void this.cdp('Runtime.releaseObject', { objectId: object.objectId }).catch(() => {})
    }
  }

  describe(backendNodeId: number): Promise<ElementRef> {
    return this.call(backendNodeId, describeElement)
  }

  /** Runs `capture` with the element outlined on the page. */
  async withOutline<T>(backendNodeId: number, capture: () => Promise<T>): Promise<T> {
    await this.call(backendNodeId, outlineElement)
    try {
      return await capture()
    } finally {
      await this.call(backendNodeId, removeOutline).catch(() => {})
    }
  }
}

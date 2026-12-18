import { debuggerLease, type DebuggerLease, type LeasedPage } from '../debugger-lease'

/**
 * The `dom` wall (task C, docs/architecture/browser-extensions-plan.md): what extensions draw in a page, hidden through
 * the tab's debugger. CDP sees into closed shadow roots, which the page's scripts and isolated worlds do not: every
 * element whose tree (closed shadow roots included) loads a resource of one of the extensions (`chrome-extension://<id>/`
 * in any attribute, or in a `<style>` of its shadow) gets an attribute on its outermost host, and one constructable
 * stylesheet per document (allowed by any CSP), in an isolated world of its own, hides those, and the extensions'
 * frames by their address at once. Out-of-process frames are walked through sessions of their own.
 *
 * Cosmetic, not the boundary: a page (or the agent's `browser_evaluate`) can take the attribute off; the `messages`
 * wall is what keeps a walled extension from a controlled tab. Its own CDP session on the tab, so the node ids of the
 * page's other debugger users (the picker, the recorder, Playwright) are left alone.
 */

/** The attribute on what a walled extension drew in a controlled tab, and the one of an agent's screenshot. */
export const WALL_ATTRIBUTE = 'data-renshi-ext-hidden'
export const SHOT_ATTRIBUTE = 'data-renshi-ext-shot'
/** The isolated world the sheets live in (CDP's, by name: the agent overlay's is Electron's world 4044). */
const WORLD = 'renshi-extension-walls'
/** An extension's resource, and its id. */
const EXTENSION_RESOURCE = /chrome-extension:\/\/([a-p]{32})\//g
/** A scan at least this often while marked (a mutation brings it sooner), and no sooner than `MIN_GAP_MS` after one. */
const IDLE_SCAN_MS = 3000
const SOON_MS = 60
const MIN_GAP_MS = 300

/** What a page's debugger needs here: Electron's `WebContents` in the app, a fake in the tests. */
export type WalledPage = LeasedPage

/** What to hide: the extensions it applies to, and how. */
export interface Marking {
  /** The attribute put on their hosts (each marking its own, so a screenshot's never undoes the wall's). */
  attribute: string
  /** The extension ids it hides; null: every extension. */
  ids: ReadonlySet<string> | null
  /** `none`: gone, the page reflowing (the wall); `invisible`: not drawn, in place (a screenshot, nothing moves). */
  how: 'none' | 'invisible'
}

interface DomNode {
  nodeId: number
  backendNodeId?: number
  nodeType?: number
  nodeName?: string
  nodeValue?: string
  frameId?: string
  attributes?: string[]
  children?: DomNode[]
  shadowRoots?: DomNode[]
  contentDocument?: DomNode
}

/** What one walk of a document found: the hosts to mark, the nodes marked now, and the documents (frames) in it. */
export interface Found {
  hosts: Set<number>
  marked: Set<number>
  /** frame id → its document's backend id (a new document: its sheet is put in again). */
  documents: Map<string, number>
}

/** The extension ids a string names (`chrome-extension://<id>/…` anywhere in it). */
function extensionIds(value: string): string[] {
  if (!value.includes('chrome-extension://')) return []
  return [...value.matchAll(EXTENSION_RESOURCE)].map((m) => m[1])
}

/**
 * Walks a document (`DOM.getDocument` with `pierce`): the outermost host of anything of the extensions in `ids` (null:
 * any), what already carries `attribute`, and each frame's document (`mainFrame` is the root's frame id).
 */
export function findExtensionUi(root: DomNode, ids: ReadonlySet<string> | null, attribute: string, mainFrame: string): Found {
  const found: Found = { hosts: new Set(), marked: new Set(), documents: new Map([[mainFrame, root.backendNodeId ?? root.nodeId]]) }
  const matches = (value: string) => extensionIds(value).some((id) => !ids || ids.has(id))
  const walk = (node: DomNode, host: number | null, parent: DomNode | null) => {
    const attrs = node.attributes ?? []
    for (let i = 0; i + 1 < attrs.length; i += 2) {
      if (attrs[i] === attribute) found.marked.add(node.nodeId)
      else if (matches(attrs[i + 1])) found.hosts.add(host ?? node.nodeId)
    }
    // A stylesheet's text in a shadow root (an icon as a CSS url()).
    if (node.nodeType === 3 && host !== null && parent?.nodeName === 'STYLE' && matches(node.nodeValue ?? '')) found.hosts.add(host)
    for (const child of node.children ?? []) walk(child, host, node)
    // Inside a shadow root, what is drawn belongs to its host: the outermost one is hidden.
    for (const shadow of node.shadowRoots ?? []) walk(shadow, host ?? node.nodeId, node)
    if (node.contentDocument) {
      if (node.frameId) found.documents.set(node.frameId, node.contentDocument.backendNodeId ?? node.contentDocument.nodeId)
      // A frame's own document is a page of its own: what an extension draws there is hidden in it, not its frame.
      walk(node.contentDocument, null, node)
    }
  }
  walk(root, null, null)
  return found
}

/** The rules of a marking's sheet: its attribute, and (the wall) the extensions' frames and pictures by address. */
export function sheetRules(marking: Marking): string {
  const hide = marking.how === 'none' ? 'display: none !important; visibility: hidden !important; pointer-events: none !important' : 'visibility: hidden !important'
  const selectors = [`[${marking.attribute}]`]
  if (marking.how === 'none' && marking.ids)
    for (const id of [...marking.ids].sort()) {
      const at = `chrome-extension://${id}/`
      selectors.push(`iframe[src^="${at}"]`, `frame[src^="${at}"]`, `embed[src^="${at}"]`, `object[data^="${at}"]`, `img[src^="${at}"]`)
    }
  return `${selectors.join(', ')} { ${hide} }`
}

/** The script that puts (or replaces) a marking's sheet in a document, adopted again if the page dropped it. */
function sheetScript(attribute: string, rules: string): string {
  return `(() => {
    const key = ${JSON.stringify(`__renshiWall_${attribute}`)}
    const sheet = window[key] || (window[key] = new CSSStyleSheet())
    sheet.replaceSync(${JSON.stringify(rules)})
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  })()`
}

/** One CDP session of ours on the tab's target, or on an out-of-process frame under it. */
interface Target {
  session: string
  /** Its main frame (a page's or a frame target's id). */
  frame: string
  /** Out-of-process frames attached under it: asked once. */
  autoAttached: boolean
}

/**
 * Marks what extensions draw in one tab, on a session of its own: `scan` marks (once, or on every change of the page
 * while `watch` runs), `clear` takes every mark of its attribute off and empties its sheets, `close` ends the session.
 */
export class ExtensionUiMarker {
  private lease: DebuggerLease | null = null
  private root: Promise<Target> | null = null
  private rootSession: string | null = null
  private children = new Map<string, Target>()
  /** The documents whose sheet holds the current rules: `<frame>:<document>:<rules>`. */
  private styled = new Set<string>()
  private offEvents: (() => void) | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private scanning: Promise<void> | null = null
  private lastScan = 0
  private dirty = true
  private watching = false
  private closed = false

  constructor(
    private page: WalledPage,
    private marking: Marking
  ) {}

  /** Another set of extensions to hide (agent access changed): marks of those no longer hidden come off. */
  async setIds(ids: ReadonlySet<string> | null) {
    const before = this.marking.ids
    const same = !!before && !!ids && before.size === ids.size && [...ids].every((id) => before.has(id))
    if (same || (!before && !ids)) return
    this.marking = { ...this.marking, ids }
    await this.clearMarks()
    this.dirty = true
    if (this.watching) this.soon(0)
  }

  /** Scans now, then again whenever the page changes (debounced) and every few seconds, until `close`. */
  watch() {
    this.watching = true
    this.soon(0)
  }

  /** One pass: marks what is there now. Resolves when done (errors swallowed: the page may be going away). */
  scan(): Promise<void> {
    if (this.closed || this.page.isDestroyed()) return Promise.resolve()
    if (this.scanning) return this.scanning
    this.lastScan = Date.now()
    this.dirty = false
    this.scanning = this.pass()
      .catch(() => {})
      .finally(() => {
        this.scanning = null
        if (this.watching && !this.closed) this.soon(this.dirty ? SOON_MS : IDLE_SCAN_MS)
      })
    return this.scanning
  }

  private soon(ms: number) {
    if (this.closed) return
    if (this.timer) clearTimeout(this.timer)
    const wait = Math.max(ms, this.lastScan + MIN_GAP_MS - Date.now(), 0)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.scan()
    }, wait)
  }

  private send<T>(method: string, params: Record<string, unknown>, session: string): Promise<T> {
    if (!this.lease) throw new Error('closed')
    return this.lease.send<T>(method, params, session)
  }

  /** Our session on the tab (made on first use, again after the debugger's session ended under us). */
  private target(): Promise<Target> {
    if (!this.lease) {
      const lease = debuggerLease(this.page)
      this.lease = lease
      // A mutation of the page brings the next scan sooner; children attached under ours are walked too. Never a
      // command from here (the lease defers any anyway): only state and a timer.
      this.offEvents = lease.onEvent((method, params: Record<string, unknown>, sessionId) => this.onEvent(method, params, sessionId))
      lease.onDetach(() => {
        this.root = null
        this.rootSession = null
        this.children.clear()
        this.styled.clear()
      })
    }
    if (!this.root) {
      const lease = this.lease
      this.root = (async () => {
        const { targetInfo } = await lease.send<{ targetInfo: { targetId: string } }>('Target.getTargetInfo')
        const { sessionId } = await lease.send<{ sessionId: string }>('Target.attachToTarget', { targetId: targetInfo.targetId, flatten: true })
        this.rootSession = sessionId
        return { session: sessionId, frame: targetInfo.targetId, autoAttached: false }
      })()
      this.root.catch(() => (this.root = null))
    }
    return this.root
  }

  private onEvent(method: string, params: Record<string, unknown>, sessionId: string | undefined) {
    const root = this.rootSession
    const ours = sessionId !== undefined && (sessionId === root || this.children.has(sessionId))
    if (!ours) {
      // Our session ended (the page navigated to another process, DevTools took it): made again on the next scan.
      if (!sessionId && method === 'Target.detachedFromTarget' && params.sessionId === root) {
        this.root = null
        this.rootSession = null
        this.styled.clear()
      }
      return
    }
    if (method === 'Target.attachedToTarget') {
      const info = params.targetInfo as { targetId: string; type: string; url?: string } | undefined
      if (info?.type === 'iframe' && typeof params.sessionId === 'string' && !/^chrome-extension:/i.test(info.url ?? ''))
        this.children.set(params.sessionId, { session: params.sessionId, frame: info.targetId, autoAttached: false })
    } else if (method === 'Target.detachedFromTarget' && typeof params.sessionId === 'string') this.children.delete(params.sessionId)
    if (method.startsWith('DOM.') || method === 'Target.attachedToTarget') {
      this.dirty = true
      if (this.watching && !this.scanning && (!this.timer || method === 'DOM.documentUpdated')) this.soon(SOON_MS)
    }
  }

  private async pass() {
    const root = await this.target()
    for (const target of [root, ...this.children.values()]) {
      if (this.closed) return
      await this.markIn(target).catch(() => {})
    }
  }

  private async markIn(target: Target) {
    const { marking } = this
    if (!target.autoAttached) {
      target.autoAttached = true
      await this.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, target.session).catch(() => {})
    }
    const { root } = await this.send<{ root: DomNode }>('DOM.getDocument', { depth: -1, pierce: true }, target.session)
    const found = findExtensionUi(root, marking.ids, marking.attribute, target.frame)
    for (const nodeId of found.hosts) {
      if (found.marked.has(nodeId)) continue
      await this.send('DOM.setAttributeValue', { nodeId, name: marking.attribute, value: '' }, target.session).catch(() => {})
    }
    const rules = sheetRules(marking)
    for (const [frame, documentId] of found.documents) {
      const key = `${frame}:${documentId}:${rules}`
      // Put in once per document, and again where something is hidden (the page may have dropped the sheet).
      if (this.styled.has(key) && !found.hosts.size) continue
      await this.putSheet(target.session, frame, rules)
      this.styled.add(key)
    }
  }

  private async putSheet(session: string, frameId: string, rules: string) {
    const { executionContextId } = await this.send<{ executionContextId: number }>('Page.createIsolatedWorld', { frameId, worldName: WORLD }, session)
    await this.send('Runtime.evaluate', { expression: sheetScript(this.marking.attribute, rules), contextId: executionContextId }, session)
  }

  /** Takes the marks off (and empties the sheets): the extensions draw again. */
  async clearMarks() {
    if (!this.lease || this.page.isDestroyed()) return
    const root = await this.target().catch(() => null)
    if (!root) return
    for (const target of [root, ...this.children.values()]) {
      try {
        const { root: doc } = await this.send<{ root: DomNode }>('DOM.getDocument', { depth: -1, pierce: true }, target.session)
        const found = findExtensionUi(doc, new Set(), this.marking.attribute, target.frame)
        for (const nodeId of found.marked) await this.send('DOM.removeAttribute', { nodeId, name: this.marking.attribute }, target.session).catch(() => {})
        for (const frame of found.documents.keys()) await this.putSheet(target.session, frame, '').catch(() => {})
      } catch {
        // gone meanwhile
      }
    }
    this.styled.clear()
  }

  /** Stops watching, takes the marks off (`clear`), ends its session and releases the debugger. */
  async close(clear = true) {
    if (this.closed) return
    this.watching = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    await this.scanning
    if (clear) await this.clearMarks().catch(() => {})
    this.closed = true
    const lease = this.lease
    const root = this.rootSession
    this.offEvents?.()
    this.lease = null
    if (lease && root && !this.page.isDestroyed()) await lease.send('Target.detachFromTarget', { sessionId: root }).catch(() => {})
    lease?.release()
  }
}

/** A page whose session holds extensions (Electron's `WebContents`): `withoutExtensionUi` skips the others at once. */
export type ShotPage = WalledPage & { session?: { extensions?: { getAllExtensions(): unknown[] } } }

/**
 * The agent's screenshots leave every extension's drawing out, whatever "Agents can use it" says (like
 * `withoutAgentOverlay`): marked invisible (nothing moves) for the capture only. Never holds the capture up more than
 * half a second.
 */
export async function withoutExtensionUi<T>(page: ShotPage, capture: () => Promise<T>): Promise<T> {
  if (page.isDestroyed() || !page.session?.extensions?.getAllExtensions().length) return capture()
  const marker = new ExtensionUiMarker(page, { attribute: SHOT_ATTRIBUTE, ids: null, how: 'invisible' })
  await Promise.race([marker.scan(), new Promise((resolve) => setTimeout(resolve, 500))])
  try {
    return await capture()
  } finally {
    void marker.close()
  }
}

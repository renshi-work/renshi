/**
 * The React components around a DOM element, read from React's development
 * fiber fields, so a note can say "App › SessionView › Chat › Composer" and in
 * which files those are written.
 *
 * The chain follows `_debugOwner`: the component whose render wrote the JSX of
 * the element, then the one that wrote that component's JSX, and so on. Each
 * fiber's `_debugStack` (React 19 has no `_debugSource`) is the stack of the
 * `jsx()` call that created it; its first frame outside the JSX runtime is the
 * file of the owner. Owners written in node_modules (Radix internals, lucide)
 * are left out. Line numbers are not kept: the stack points into the code Vite
 * served, not the source, so they would mislead.
 */

export type ComponentRef = {
  name: string
  /** The repo-relative (or absolute, outside the renderer root) file it is written in. */
  file?: string
}

type Fiber = {
  tag?: number
  type?: unknown
  return?: Fiber | null
  _debugOwner?: Fiber | null
  _debugStack?: { stack?: string } | string | null
}

// The Vite root of the renderer (electron.vite.config.ts): dev URLs are relative to it.
const RENDERER_ROOT = 'src/renderer'
const MAX_DEPTH = 60

function fiberOf(element: Element): Fiber | null {
  const key = Object.keys(element).find((k) => k.startsWith('__reactFiber$'))
  return key ? ((element as unknown as Record<string, Fiber>)[key] ?? null) : null
}

function nameOf(type: unknown): string {
  if (typeof type === 'function') {
    const fn = type as { displayName?: string; name?: string }
    return fn.displayName || fn.name || ''
  }
  if (type && typeof type === 'object') {
    const wrapper = type as { displayName?: string; render?: unknown; type?: unknown }
    if (wrapper.displayName) return wrapper.displayName
    // forwardRef keeps the component in `render`, memo in `type`.
    if (wrapper.render) return nameOf(wrapper.render)
    if (wrapper.type) return nameOf(wrapper.type)
  }
  return ''
}

type Frame = { fn: string; path: string }

function framesOf(fiber: Fiber): Frame[] {
  const raw = fiber._debugStack
  const stack = typeof raw === 'string' ? raw : raw?.stack
  if (!stack) return []
  return stack.split('\n').flatMap((line): Frame[] => {
    // "at Composer (http://localhost:5173/src/components/Chat.tsx?t=1:310:7)" or "at http://…:1:2"
    const match = /^at (?:(.+?) \()?(\S+?):\d+:\d+\)?$/.exec(line.trim())
    if (!match) return []
    try {
      return [{ fn: match[1] ?? '', path: decodeURIComponent(new URL(match[2]).pathname) }]
    } catch {
      return []
    }
  })
}

/**
 * Where the JSX of `fiber` was written, which is the file of `ownerName`: the
 * frame of the owner's render function, else the first frame past the JSX
 * runtime. 'library' for node_modules, undefined when the stack says nothing.
 */
function callSite(fiber: Fiber, ownerName: string): string | 'library' | undefined {
  const frames = framesOf(fiber)
  const frame =
    frames.find((f) => f.fn === ownerName || f.fn.endsWith(`.${ownerName}`)) ??
    frames.find((f) => !/jsx/i.test(f.fn) && !/\/react[_-]jsx|\/react(-[\w-]+)?\.js$/.test(f.path))
  if (!frame) return undefined
  if (frame.path.includes('/node_modules/')) return 'library'
  if (frame.path.startsWith('/@fs/')) return frame.path.slice('/@fs'.length)
  return `${RENDERER_ROOT}${frame.path}`
}

/** Named function components up the tree, for a React without the owner fields. */
function chainFromParents(fiber: Fiber): ComponentRef[] {
  const chain: ComponentRef[] = []
  let current = fiber.return
  for (let depth = 0; current && depth < MAX_DEPTH; depth++, current = current.return) {
    const name = typeof current.type === 'function' ? nameOf(current.type) : ''
    // Library internals are usually dotted (Primitive.div) or lowercase.
    if (/^[A-Z][A-Za-z0-9]*$/.test(name)) chain.unshift({ name })
  }
  return chain
}

/** The app components around `element`, outermost first. */
export function componentChain(element: Element): ComponentRef[] {
  const fiber = fiberOf(element)
  if (!fiber) return []
  if (fiber._debugOwner === undefined) return chainFromParents(fiber)
  const chain: ComponentRef[] = []
  let child: Fiber = fiber
  let owner = fiber._debugOwner
  for (let depth = 0; owner && depth < MAX_DEPTH; depth++) {
    // Server component infos have no tag; this app has none, but skip them anyway.
    if (typeof owner.tag === 'number') {
      const name = nameOf(owner.type)
      const site = callSite(child, name)
      if (name && site !== 'library') chain.unshift({ name, ...(site ? { file: site } : {}) })
    }
    child = owner
    owner = owner._debugOwner ?? null
  }
  return chain
}

import type { WebContents } from 'electron'

/**
 * What the user sees while the agent drives a tab: a glow around the page and
 * a cursor that glides to wherever the agent points, clicks or types. It lives
 * in the page (the native view covers anything the app draws), in one element
 * (<renshi-agent-overlay>, under <html>) with a closed shadow root, hidden from
 * assistive tech and from screenshots (withoutAgentOverlay). The script runs in an isolated world: the page never sees
 * its code or its listeners.
 */

/** The `agent` token of @renshi/design theme.css (oklch(0.7 0.19 44)); the page cannot read the app's CSS. */
const AGENT_COLOR = '#fa6e22'
/** Any id in Electron's range, away from 0 (the page) and 999 (Electron's own). */
const WORLD_ID = 4044

export interface AgentPoint {
  x: number
  y: number
}

export type AgentOverlayCommand =
  /** Shows the overlay (again); `at` places the cursor where the agent left it on the previous page. */
  | { type: 'show'; at: AgentPoint | null }
  /** Fades it out and removes it. */
  | { type: 'hide' }
  /** Hides it for a screenshot, resolving once that is painted. */
  | { type: 'conceal'; hidden: boolean }
  /** Where the agent's pointer is. */
  | { type: 'where' }

/**
 * Runs in the page, serialized with toString(): it must stay self-contained.
 * Built from the DOM and CSSOM only (no markup, no <style>), so a strict CSP or
 * Trusted Types policy has nothing to block.
 */
function agentOverlay(command: AgentOverlayCommand, color: string): AgentPoint | null | Promise<null> {
  interface Step extends AgentPoint {
    press: boolean
  }
  interface Glide {
    from: AgentPoint
    to: Step
    /** Control point of the quadratic curve: a slight arc, like a hand moving a mouse. */
    bend: AgentPoint
    start: number
    duration: number
  }
  interface Overlay {
    host: HTMLElement
    cursor: HTMLElement
    arrow: SVGSVGElement
    ripple: HTMLElement
    /** Where the cursor is drawn. */
    pos: AgentPoint | null
    /** Where the agent's pointer really is (ahead of the drawing while it glides). */
    last: AgentPoint | null
    queue: Step[]
    glide: Glide | null
    frame: number
    lastPointer: number
    leaving: number | undefined
    stop(): void
  }
  // The arrow's tip in its 24 px box.
  const TIP = { x: 5, y: 3 }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const scope = window as unknown as { __renshiAgentOverlay?: Overlay }
  const current = scope.__renshiAgentOverlay

  if (command.type === 'where') return current?.last ?? null
  if (command.type === 'conceal') {
    if (!current) return null
    current.host.style.setProperty('visibility', command.hidden ? 'hidden' : 'visible')
    // Two frames make sure the change is painted; a hidden view has none, hence the timeout.
    return new Promise((resolve) => {
      const done = () => resolve(null)
      requestAnimationFrame(() => requestAnimationFrame(done))
      setTimeout(done, 100)
    })
  }
  if (command.type === 'hide') {
    if (!current) return null
    current.host.style.setProperty('opacity', '0')
    clearTimeout(current.leaving)
    current.leaving = window.setTimeout(() => {
      current.stop()
      current.host.remove()
      if (scope.__renshiAgentOverlay === current) delete scope.__renshiAgentOverlay
    }, 400)
    return current.last
  }
  if (current) {
    clearTimeout(current.leaving)
    current.leaving = undefined
    // The page may have replaced the document element since.
    if (!current.host.isConnected) document.documentElement.append(current.host)
    current.host.style.setProperty('opacity', '1')
    return current.last
  }

  const style = (el: HTMLElement | SVGElement, props: Record<string, string>) => {
    for (const [name, value] of Object.entries(props)) el.style.setProperty(name, value)
  }
  const host = document.createElement('renshi-agent-overlay')
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  style(host, {
    all: 'initial',
    position: 'fixed',
    inset: '0',
    'z-index': '2147483647',
    'pointer-events': 'none',
    contain: 'strict',
    opacity: '0',
    transition: 'opacity 300ms ease'
  })
  const root = host.attachShadow({ mode: 'closed' })

  const glow = document.createElement('div')
  style(glow, {
    position: 'absolute',
    inset: '0',
    'box-shadow': `inset 0 0 0 2px ${color}, inset 0 0 32px 4px ${color}73`
  })
  if (!still) glow.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 1600, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' })

  const cursor = document.createElement('div')
  style(cursor, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: '24px',
    height: '24px',
    opacity: '0',
    transition: 'opacity 200ms ease',
    'will-change': 'transform'
  })
  const ripple = document.createElement('div')
  style(ripple, {
    position: 'absolute',
    left: `${TIP.x - 16}px`,
    top: `${TIP.y - 16}px`,
    width: '32px',
    height: '32px',
    'box-sizing': 'border-box',
    'border-radius': '50%',
    border: `2px solid ${color}`,
    opacity: '0'
  })
  const svg = 'http://www.w3.org/2000/svg'
  const arrow = document.createElementNS(svg, 'svg')
  arrow.setAttribute('viewBox', '0 0 24 24')
  arrow.setAttribute('width', '24')
  arrow.setAttribute('height', '24')
  style(arrow, {
    position: 'absolute',
    inset: '0',
    overflow: 'visible',
    filter: 'drop-shadow(0 1px 2px rgb(0 0 0 / 0.35))',
    'transform-origin': `${TIP.x}px ${TIP.y}px`
  })
  const path = document.createElementNS(svg, 'path')
  path.setAttribute('d', 'M5 3v16.5l4.6-4.3 3 6.6 2.9-1.3-3-6.5h6.3Z')
  path.setAttribute('fill', color)
  path.setAttribute('stroke', '#fff')
  path.setAttribute('stroke-width', '1.5')
  path.setAttribute('stroke-linejoin', 'round')
  arrow.append(path)
  cursor.append(ripple, arrow)
  root.append(glow, cursor)

  const o: Overlay = {
    host,
    cursor,
    arrow,
    ripple,
    pos: null,
    last: command.at,
    queue: [],
    glide: null,
    frame: 0,
    lastPointer: 0,
    leaving: undefined,
    stop: () => {}
  }

  const place = (p: AgentPoint) => {
    o.pos = p
    cursor.style.setProperty('transform', `translate3d(${p.x - TIP.x}px, ${p.y - TIP.y}px, 0)`)
    cursor.style.setProperty('opacity', '1')
  }
  const press = () => {
    ripple.animate(
      [
        { transform: 'scale(0.3)', opacity: 1 },
        { transform: 'scale(1.5)', opacity: 0 }
      ],
      { duration: 450, easing: 'ease-out' }
    )
    arrow.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.8)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' })
  }
  const schedule = () => {
    if (!o.frame) o.frame = requestAnimationFrame(tick)
  }
  // Glides through the queued steps one by one, faster when the agent is ahead.
  const tick = (now: number) => {
    o.frame = 0
    let glide = o.glide
    if (!glide) {
      const step = o.queue.shift()
      if (!step) return
      const from = o.pos
      const dist = from ? Math.hypot(step.x - from.x, step.y - from.y) : 0
      if (!from || dist < 2 || still) {
        place(step)
        if (step.press) press()
        return schedule()
      }
      const bend = Math.min(dist * 0.15, 60)
      glide = o.glide = {
        from,
        to: step,
        bend: {
          x: (from.x + step.x) / 2 - ((step.y - from.y) / dist) * bend,
          y: (from.y + step.y) / 2 + ((step.x - from.x) / dist) * bend
        },
        start: now,
        duration: Math.min(700, 220 + dist * 0.45) * (o.queue.length ? 0.6 : 1)
      }
    }
    const t = Math.min(1, (now - glide.start) / glide.duration)
    const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    const a = 1 - k
    place({
      x: a * a * glide.from.x + 2 * a * k * glide.bend.x + k * k * glide.to.x,
      y: a * a * glide.from.y + 2 * a * k * glide.bend.y + k * k * glide.to.y
    })
    if (t >= 1) {
      o.glide = null
      if (glide.to.press) press()
    }
    if (o.glide || o.queue.length) schedule()
  }
  const enqueue = (x: number, y: number, isPress: boolean) => {
    const tail = o.queue[o.queue.length - 1]
    // Consecutive moves only need their last point; a press right where the pointer went is that move's click.
    if (tail && !tail.press && (!isPress || Math.hypot(tail.x - x, tail.y - y) < 1)) Object.assign(tail, { x, y, press: isPress })
    else o.queue.push({ x, y, press: isPress })
    if (o.queue.length > 8) o.queue.splice(0, o.queue.length - 8)
    o.last = { x, y }
    schedule()
  }

  const onMove = (e: PointerEvent) => {
    o.lastPointer = performance.now()
    enqueue(e.clientX, e.clientY, false)
  }
  const onDown = (e: PointerEvent) => {
    o.lastPointer = performance.now()
    enqueue(e.clientX, e.clientY, true)
  }
  // Filling a field focuses it without moving the mouse: go there anyway, to the start of the field.
  const onFocus = (e: FocusEvent) => {
    if (performance.now() - o.lastPointer < 500 || !(e.target instanceof Element)) return
    const r = e.target.getBoundingClientRect()
    if (!r.width || !r.height) return
    enqueue(r.left + Math.min(r.width / 2, 24), r.top + r.height / 2, false)
  }
  const opts = { capture: true, passive: true }
  window.addEventListener('pointermove', onMove, opts)
  window.addEventListener('pointerdown', onDown, opts)
  window.addEventListener('focusin', onFocus, opts)
  o.stop = () => {
    cancelAnimationFrame(o.frame)
    window.removeEventListener('pointermove', onMove, opts)
    window.removeEventListener('pointerdown', onDown, opts)
    window.removeEventListener('focusin', onFocus, opts)
  }

  if (command.at) place(command.at)
  scope.__renshiAgentOverlay = o
  document.documentElement.append(host)
  requestAnimationFrame(() => host.style.setProperty('opacity', '1'))
  return o.last
}

/** Runs an overlay command in the tab's main frame. */
export async function agentOverlayCommand(wc: WebContents, command: AgentOverlayCommand): Promise<AgentPoint | null> {
  const code = `(${agentOverlay.toString()})(${JSON.stringify(command)}, ${JSON.stringify(AGENT_COLOR)})`
  return ((await wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }])) as AgentPoint | null) ?? null
}

/**
 * Takes a screenshot without the overlay: screenshots are evidence (bug reports) or
 * what the agent looks at. Hidden from the overlay's own script, since a strict CSP
 * would block a stylesheet such as Playwright's screenshot `style`.
 */
export async function withoutAgentOverlay<T>(wc: WebContents, capture: () => Promise<T>): Promise<T> {
  const conceal = (hidden: boolean) =>
    // A page stuck in a dialog never answers: never hold the screenshot up for long.
    Promise.race([agentOverlayCommand(wc, { type: 'conceal', hidden }), new Promise((r) => setTimeout(r, 500))]).catch(() => {})
  if (wc.isDestroyed()) return capture()
  await conceal(true)
  try {
    return await capture()
  } finally {
    if (!wc.isDestroyed()) void conceal(false)
  }
}

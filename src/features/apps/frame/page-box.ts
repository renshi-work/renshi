import type { FrameGeometry } from '../shared/frame'
import { fits, pageBoxStyle } from './geometry'
import type { FramePort } from './port'

/** How long new insets wait for the viewport they were made for before they apply anyway. */
const WAIT_MS = 100

export interface PageBox {
  /** The page box's element (`B`): its content height goes to Renshi while it is as tall as its content. */
  observe(element: HTMLElement | null): void
}

/**
 * The page box `B` in the frame (docs/adr/0007, G1): its insets, as CSS variables page.tsx reads, follow Renshi's
 * `geometry`. New insets wait for the viewport size they were made for (the parent resizes the iframe in the same
 * re-sync), so the page box never jumps a frame ahead of the iframe.
 */
export function placePageBox(win: Window, port: FramePort, first: FrameGeometry): PageBox {
  const root = win.document.documentElement
  let pending: FrameGeometry | null = null
  let tall = false
  let element: HTMLElement | null = null
  let sent = -1
  const viewport = () => ({ width: win.innerWidth, height: win.innerHeight })
  const apply = (geometry: FrameGeometry) => {
    pending = null
    tall = geometry.page[2] === null
    for (const [name, value] of Object.entries(pageBoxStyle(geometry))) root.style.setProperty(name, value)
    report()
  }
  const set = (geometry: FrameGeometry) => {
    if (fits(geometry, viewport())) return apply(geometry)
    pending = geometry
    setTimeout(() => pending === geometry && apply(geometry), WAIT_MS)
  }
  // As tall as its content (inside a Renshi scroller): Renshi sizes the frame to it.
  const report = () => {
    if (!tall || !element) return
    const height = Math.ceil(element.getBoundingClientRect().height)
    if (height === sent) return
    sent = height
    port.tell('height', { height })
  }
  const sizes = new ResizeObserver(report)
  win.addEventListener('resize', () => {
    if (pending && fits(pending, viewport())) apply(pending)
  })
  port.on('geometry', ({ geometry }) => set(geometry))
  set(first)
  return {
    observe(next) {
      if (element) sizes.unobserve(element)
      element = next
      if (next) sizes.observe(next)
    }
  }
}

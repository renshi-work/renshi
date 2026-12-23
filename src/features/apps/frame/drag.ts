import type { AppItemData } from '../shared'
import type { DropEffect, EffectAllowed } from '../shared/frame'
import { dragDataOf, RelayedDrag, transferValues } from './drag-events'
import type { FramePort } from './port'

/** The item `draggable` (@renshi/app) gave the drag starting now: it goes to Renshi with the drag's start. */
let dragged: AppItemData | null = null
export const dragItem = (item: AppItemData) => void (dragged = item)

/**
 * Drags between the page and Renshi (docs/adr/0007). Chromium delivers none between this frame and Renshi's document, so:
 * - Out of the page: at `dragstart` Renshi lifts the frame over the whole window, so the drag stays over this document.
 *   Over Renshi (the frame's empty body, outside the page box), each point goes to Renshi, which fires the drag's events on
 *   its element there and answers the effect: set as the drag's, the native cursor and drag image stay. The drop goes
 *   the same way; the page's own drop zones take theirs natively.
 * - Into the page: Renshi sends a drag of its own (or of another app's page) over this frame as `dragIn`, and the events
 *   are fired here on the element at the point; a text field takes the text, as a native drop.
 */
export function relayDrags(win: Window, port: FramePort) {
  const doc = win.document
  /** Renshi's element at the point, not the page's: the frame's empty document around the page box. */
  const overRenshi = (target: EventTarget | null) => target === doc.documentElement || target === doc.body
  let out: { answer: DropEffect; over: boolean } | null = null
  const end = () => {
    if (!out) return
    out = null
    doc.documentElement.removeAttribute('data-renshi-dragging')
    port.tell('dragEnd', {})
  }

  win.addEventListener('dragstart', (e) => {
    // After the page's handlers (bubbling to the window last): the data they set is there.
    const item = dragged
    dragged = null
    if (!e.isTrusted || e.defaultPrevented || !e.dataTransfer) return
    out = { answer: 'none', over: false }
    // No item highlight while the drag lasts (globals.css).
    doc.documentElement.setAttribute('data-renshi-dragging', '')
    port.tell('dragStart', { ...(item && { item }), data: dragDataOf(e.dataTransfer), allowed: e.dataTransfer.effectAllowed as EffectAllowed })
  })
  win.addEventListener('dragover', (e) => {
    if (!out || !e.isTrusted) return
    if (!overRenshi(e.target)) {
      if (out.over) port.tell('dragLeave', {})
      out.over = false
      out.answer = 'none'
      return
    }
    out.over = true
    port.tell('dragOver', { x: e.clientX, y: e.clientY })
    if (out.answer === 'none' || !e.dataTransfer) return
    e.preventDefault()
    e.dataTransfer.dropEffect = out.answer
  })
  win.addEventListener('drop', (e) => {
    if (!out || !e.isTrusted || !overRenshi(e.target)) return
    e.preventDefault()
    out.over = false
    port.tell('drop', { x: e.clientX, y: e.clientY })
  })
  // A drop anywhere ends the drag, after its handlers: a page moving the dragged element (Odoo's card to another
  // column) loses its dragend with it. On the window in capture, as dragend. Lifted over the window, the frame also
  // hears the next mouse move after any drag (no button held), should a cancelled drag's dragend be lost.
  win.addEventListener('drop', (e) => e.isTrusted && setTimeout(end), true)
  win.addEventListener('dragend', end, true)
  win.addEventListener('mousemove', (e) => e.buttons === 0 && end(), true)
  port.on('dragAnswer', ({ effect }) => {
    if (out) out.answer = effect
  })

  // ---- into the page
  let into: RelayedDrag | null = null
  port.on('dragIn', (drag) => {
    if (drag.phase === 'leave') {
      into?.leave()
      into = null
      return
    }
    into ??= new RelayedDrag((x, y) => doc.elementFromPoint(x, y), drag.allowed)
    if (drag.phase === 'over') {
      const values = Object.fromEntries(drag.types.map((type) => [type, '']))
      port.tell('dragInEffect', { effect: into.over(drag.x, drag.y, values) })
      return
    }
    into.drop(drag.x, drag.y, transferValues(drag.data))
    into = null
  })
}

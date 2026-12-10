import { APP_OBJECT_DRAG_TYPE } from '../../shared'
import type { DragData, DropEffect, EffectAllowed, FrameDown } from '../../shared/frame'
import { dragDataOf, RelayedDrag, relayedTypes, transferValues } from '../../frame/drag-events'
import { setDraggedAppObject } from '../apps'
import type { FrameDrag } from './frame-host'

/** An app page's frame on screen, as the drag relay sees it (`FramePlace`). */
export interface DragPlace {
  readonly frame: HTMLIFrameElement
  readonly place: HTMLElement
  readonly host: { post(message: FrameDown): void } | null
  /** What the page's element under a relayed drag last allowed (its `dragInEffect`). */
  inEffect: DropEffect
  /** Lifted over the whole window while its page's drag lasts. */
  setDragging(on: boolean): void
  /** On screen and connected: a drag may reach its page. */
  takesDrags(): boolean
}

type Start = Extract<FrameDrag, { op: 'dragStart' }>

/**
 * A drag relayed into an app's page (docs/adr/0007): a drag of Renshi's own, or of another app's page, over the frame. The
 * frame fires its events on its own element; points go in the frame's coordinates, the data only at the drop.
 */
class DragInto {
  private place: DragPlace | null = null

  over(place: DragPlace, x: number, y: number, types: string[], allowed: EffectAllowed): DropEffect {
    if (place !== this.place) {
      this.leave()
      this.place = place
      place.inEffect = 'none'
    }
    const at = place.frame.getBoundingClientRect()
    place.host?.post({ type: 'dragIn', phase: 'over', x: x - at.x, y: y - at.y, types: relayedTypes(types), allowed })
    return place.inEffect
  }

  leave() {
    this.place?.host?.post({ type: 'dragIn', phase: 'leave' })
    this.place = null
  }

  drop(place: DragPlace, x: number, y: number, data: DragData, allowed: EffectAllowed) {
    this.place = null
    const at = place.frame.getBoundingClientRect()
    // A native drop focuses the field it lands in: the frame takes the focus first (Renshi's own call), so the page can.
    place.frame.focus()
    place.host?.post({ type: 'dragIn', phase: 'drop', x: x - at.x, y: y - at.y, data, allowed })
  }
}

/**
 * A drag out of an app's page, relayed to what is under it in Renshi's window (docs/adr/0007). The frame is lifted over the
 * window for the drag, so the native drag stays over its own document, and it tells each point outside its page. Renshi
 * fires the drag's events on its element there (the message box's zone, Notes, a text field, any handler), or relays it
 * into another app's page under it, and answers the effect. The item is the one `AppFrameHost` made of THIS frame's app.
 */
export class PageDragOut {
  private relay: RelayedDrag
  private into = new DragInto()
  private intoPlace: DragPlace | null = null

  constructor(
    private from: DragPlace,
    private start: Start,
    private places: () => Iterable<DragPlace>
  ) {
    this.relay = new RelayedDrag((x, y) => this.renshiAt(x, y), start.allowed)
    setDraggedAppObject(start.object ?? null)
    from.setDragging(true)
  }

  /** The drag's data by type: an app item under Renshi's own type, and its web data; `empty` while it moves. */
  private values(empty: boolean): Record<string, string> {
    const { object, data } = this.start
    return { ...(object && { [APP_OBJECT_DRAG_TYPE]: empty ? '' : JSON.stringify(object) }), ...transferValues(data, empty) }
  }

  /** Renshi's element at a point of the window, under the lifted frame; another app's frame is relayed into instead. */
  private elementAt(x: number, y: number): Element | null {
    return document.elementsFromPoint(x, y).find((element) => element !== this.from.frame) ?? null
  }

  private renshiAt(x: number, y: number): Element | null {
    const element = this.elementAt(x, y)
    return this.pageAt(element) ? null : element
  }

  private pageAt(element: Element | null): DragPlace | null {
    if (!(element instanceof HTMLIFrameElement)) return null
    for (const place of this.places()) if (place !== this.from && place.frame === element && place.takesDrags()) return place
    return null
  }

  /** A point in the frame's coordinates, in the window's. */
  private inWindow(x: number, y: number): [number, number] {
    const at = this.from.frame.getBoundingClientRect()
    return [x + at.x, y + at.y]
  }

  over(fx: number, fy: number): DropEffect {
    const [x, y] = this.inWindow(fx, fy)
    const page = this.pageAt(this.elementAt(x, y))
    if (page) {
      this.relay.leave()
      this.intoPlace = page
      return this.into.over(page, x, y, Object.keys(transferValues(this.start.data)), this.start.allowed)
    }
    if (this.intoPlace) this.into.leave()
    this.intoPlace = null
    return this.relay.over(x, y, this.values(true))
  }

  leave() {
    this.relay.leave()
    this.into.leave()
    this.intoPlace = null
  }

  drop(fx: number, fy: number) {
    const [x, y] = this.inWindow(fx, fy)
    const page = this.pageAt(this.elementAt(x, y))
    if (page) this.into.drop(page, x, y, this.start.data, this.start.allowed)
    else this.relay.drop(x, y, this.values(false))
    this.intoPlace = null
  }

  end() {
    this.leave()
    setDraggedAppObject(null)
    this.from.setDragging(false)
  }
}

/**
 * Drags of Renshi's own (the transcript's text, a link) into the app pages on screen. For the drag's length the app
 * iframes take no pointer events, so Renshi's window hears it over them too, and relays it into the page under it.
 * A drag from the system (files) starts nowhere in Renshi: it reaches a page natively, as before.
 */
export function relayRenshiDrags(places: () => Iterable<DragPlace>) {
  let on = false
  const into = new DragInto()
  let over: DragPlace | null = null
  const pageAt = (x: number, y: number) => {
    const element = document.elementFromPoint(x, y)
    for (const place of places()) if (element && place.place.contains(element) && place.takesDrags()) return place
    return null
  }
  const stop = () => {
    if (!on) return
    on = false
    into.leave()
    over = null
    for (const place of places()) place.frame.style.pointerEvents = ''
  }
  window.addEventListener(
    'dragstart',
    (e) => {
      if (!e.isTrusted) return
      on = true
      for (const place of places()) place.frame.style.pointerEvents = 'none'
    },
    true
  )
  window.addEventListener(
    'dragover',
    (e) => {
      if (!on || !e.isTrusted || !e.dataTransfer) return
      const place = pageAt(e.clientX, e.clientY)
      if (!place) {
        if (over) into.leave()
        over = null
        return
      }
      over = place
      const effect = into.over(place, e.clientX, e.clientY, [...e.dataTransfer.types], e.dataTransfer.effectAllowed as EffectAllowed)
      if (effect === 'none') return
      e.preventDefault()
      e.dataTransfer.dropEffect = effect
    },
    true
  )
  window.addEventListener(
    'drop',
    (e) => {
      if (!on || !e.isTrusted || !e.dataTransfer) return
      const place = pageAt(e.clientX, e.clientY)
      if (place) {
        e.preventDefault()
        into.drop(place, e.clientX, e.clientY, dragDataOf(e.dataTransfer), e.dataTransfer.effectAllowed as EffectAllowed)
        over = null
      }
      stop()
    },
    true
  )
  window.addEventListener('dragend', stop, true)
  // Should the dragend be lost with its source (removed meanwhile): the next move without a button held.
  window.addEventListener('mousemove', (e) => e.buttons === 0 && stop(), true)
}

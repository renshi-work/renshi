import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Select as DesignSelect } from '@renshi/design/components/select'
import { heldInPlace, keepsSelectOpen, listShift, type Point } from './select-open'

/** The open Select's trigger (one is open at a time: Radix's Select is modal). */
const openTrigger = () => document.querySelector<HTMLElement>('[data-slot="select-trigger"][data-state="open"]')
/**
 * Radix's fixed wrapper of an open item-aligned list (a popper list follows its trigger by itself): the content's parent,
 * a `position: fixed` child of `<body>` in Radix Select 2.4.1. Anything else: none, nothing is moved.
 */
function itemAlignedWrapper(): HTMLElement | null {
  const wrapper = document.querySelector<HTMLElement>('[data-slot="select-content"][data-align-trigger="true"]')?.parentElement
  return wrapper && wrapper.parentElement === document.body && wrapper.style.position === 'fixed' ? wrapper : null
}
const corner = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
}

/** The last press on a Select's trigger, from the trigger's top-left, while its button is down (the press that opens it). */
let press: { at: Point; trigger: Element; down: boolean } | null = null
const fromTrigger = (trigger: Element, e: PointerEvent): Point => {
  const r = trigger.getBoundingClientRect()
  return { x: e.clientX - r.x, y: e.clientY - r.y }
}
let watching = false
function watchPresses() {
  if (watching) return
  watching = true
  window.addEventListener(
    'pointerdown',
    (e) => {
      const trigger = e.target instanceof Element ? e.target.closest('[data-slot="select-trigger"]') : null
      press = trigger ? { at: fromTrigger(trigger, e), trigger, down: true } : null
    },
    true
  )
  // After the open list's own listener (capture, on the window, added when it opened).
  window.addEventListener('pointerup', () => press && (press.down = false))
}

/**
 * `@renshi/ui`'s `Select` in a page's frame: `@renshi/design`'s, with its open state kept here, so a close Radix makes on
 * the frame's own `resize` (Renshi lifting the frame), or on the release of the opening press held in place, is ignored;
 * an item-aligned list is kept on its trigger (`select-open.ts`). `open`, `defaultOpen` and `onOpenChange` work as before.
 */
export function Select({ open: openProp, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof DesignSelect>) {
  watchPresses()
  const [own, setOwn] = useState(defaultOpen ?? false)
  const open = openProp ?? own
  const told = useRef(onOpenChange)
  useLayoutEffect(() => {
    told.current = onOpenChange
  })
  /** The opening press's release, while it is being dispatched, when it was held in place: its close is dropped. */
  const heldRelease = useRef<Event | null>(null)
  const set = useCallback((next: boolean) => {
    setOwn(next)
    told.current?.(next)
  }, [])
  const change = useCallback(
    (next: boolean) => {
      const event = window.event
      if (keepsSelectOpen(next, event?.type)) return
      if (!next && event && event === heldRelease.current) return
      set(next)
    },
    [set]
  )

  // The release of the press that opened it, judged from the trigger: a tall frame's lift moves page coordinates, not
  // the trigger under the pointer.
  useLayoutEffect(() => {
    if (!open || !press?.down) return
    const opening = press
    const release = (e: PointerEvent) => {
      if (!opening.trigger.isConnected || !heldInPlace(opening.at, fromTrigger(opening.trigger, e))) return
      // Before Radix's (on the document) and the item's: no drag, no pick, no close.
      e.preventDefault()
      heldRelease.current = e
      setTimeout(() => heldRelease.current === e && (heldRelease.current = null))
    }
    window.addEventListener('pointerup', release, { capture: true, once: true })
    return () => window.removeEventListener('pointerup', release, { capture: true })
  }, [open])

  // Taken once per opening: the list's offset from its trigger, then kept each frame while it is open.
  useEffect(() => {
    if (!open) return
    let offset: Point | null = null
    let frame = 0
    const watch = () => {
      frame = requestAnimationFrame(watch)
      const wrapper = itemAlignedWrapper()
      if (!wrapper) return
      const box = wrapper.getBoundingClientRect()
      const [tx = 0, ty = 0] = (wrapper.style.translate || '0px 0px').split(' ').map(parseFloat)
      const placed = { x: box.x - tx, y: box.y - ty }
      const trigger = openTrigger()
      if (!offset) {
        if (trigger) offset = { x: placed.x - corner(trigger).x, y: placed.y - corner(trigger).y }
        return
      }
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const shift = listShift(offset, trigger ? corner(trigger) : null, placed, box, viewport)
      if (!shift) {
        cancelAnimationFrame(frame)
        return set(false)
      }
      const next = shift.x || shift.y ? `${shift.x}px ${shift.y}px` : ''
      if (wrapper.style.translate !== next) wrapper.style.translate = next
    }
    watch()
    return () => cancelAnimationFrame(frame)
  }, [open, set])

  return <DesignSelect {...props} open={open} onOpenChange={change} />
}

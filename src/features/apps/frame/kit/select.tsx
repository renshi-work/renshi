import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Select as DesignSelect } from '@renshi/design/components/select'
import { keepsSelectOpen, listShift, type Point } from './select-open'

/** The open Select's trigger (one is open at a time: Radix's Select is modal). */
const openTrigger = () => document.querySelector<HTMLElement>('[data-slot="select-trigger"][data-state="open"]')
/** Radix's fixed wrapper of an open item-aligned list (a popper list follows its trigger by itself). */
const itemAlignedWrapper = () => document.querySelector<HTMLElement>('[data-slot="select-content"][data-align-trigger="true"]')?.parentElement ?? null
const corner = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
}

/**
 * `@renshi/ui`'s `Select` in a page's frame: `@renshi/design`'s, with its open state kept here so a close Radix makes on
 * the frame's own `resize` (Renshi lifting the frame) is ignored, and an item-aligned list kept on its trigger
 * (`select-open.ts`). `open`, `defaultOpen` and `onOpenChange` work as before.
 */
export function Select({ open: openProp, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof DesignSelect>) {
  const [own, setOwn] = useState(defaultOpen ?? false)
  const open = openProp ?? own
  const told = useRef(onOpenChange)
  useLayoutEffect(() => {
    told.current = onOpenChange
  })
  const set = useCallback((next: boolean) => {
    setOwn(next)
    told.current?.(next)
  }, [])
  const change = useCallback(
    (next: boolean) => {
      if (!keepsSelectOpen(next, window.event?.type)) set(next)
    },
    [set]
  )

  // Taken once per opening: the list's offset from its trigger, then kept each frame while it is open.
  useEffect(() => {
    if (!open) return
    let offset: Point | null = null
    let frame = 0
    const watch = () => {
      frame = requestAnimationFrame(watch)
      const wrapper = itemAlignedWrapper()
      if (!wrapper) return
      const shown = corner(wrapper)
      const [tx = 0, ty = 0] = (wrapper.style.translate || '0px 0px').split(' ').map(parseFloat)
      const placed = { x: shown.x - tx, y: shown.y - ty }
      const trigger = openTrigger()
      if (!offset) {
        if (trigger) offset = { x: placed.x - corner(trigger).x, y: placed.y - corner(trigger).y }
        return
      }
      const shift = listShift(offset, trigger ? corner(trigger) : null, placed)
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

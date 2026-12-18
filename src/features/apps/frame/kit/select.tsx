import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { Select as DesignSelect } from '@renshi/design/components/select'
import { closesOnMove, keepsSelectOpen, type Box } from './select-open'

/** The open Select's trigger and list (one is open at a time: Radix's Select is modal). */
const openTrigger = () => document.querySelector<HTMLElement>('[data-slot="select-trigger"][data-state="open"]')
const box = (el: HTMLElement | null): Box | null => {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height }
}

/**
 * `@renshi/ui`'s `Select` in a page's frame: `@renshi/design`'s, with its open state kept here so a close Radix makes
 * on the frame's own `resize` (Renshi lifting the frame) is ignored, while an item-aligned list still closes when its
 * trigger moves (`select-open.ts`). `open`, `defaultOpen` and `onOpenChange` work as before.
 */
export function Select({ open: openProp, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof DesignSelect>) {
  const [own, setOwn] = useState(defaultOpen ?? false)
  const open = openProp ?? own
  const set = useCallback(
    (next: boolean) => {
      setOwn(next)
      onOpenChange?.(next)
    },
    [onOpenChange]
  )
  const change = useCallback((next: boolean) => !keepsSelectOpen(next, window.event?.type) && set(next), [set])

  useEffect(() => {
    if (!open) return
    const atOpen = box(openTrigger())
    if (!atOpen) return
    let frame = requestAnimationFrame(function watch() {
      const itemAligned = !!document.querySelector('[data-slot="select-content"][data-align-trigger="true"]')
      if (closesOnMove(itemAligned, atOpen, box(openTrigger()))) return set(false)
      frame = requestAnimationFrame(watch)
    })
    return () => cancelAnimationFrame(frame)
  }, [open, set])

  return <DesignSelect {...props} open={open} onOpenChange={change} />
}

import { useCallback, useState, type ComponentProps } from 'react'
import { Select as DesignSelect } from '@renshi/design/components/select'
import { keepsSelectOpen } from './select-open'

/**
 * `@renshi/ui`'s `Select` in a page's frame: `@renshi/design`'s, with its open state kept here so a close Radix makes
 * on the frame's own `resize` (Renshi lifting or re-placing the frame) is ignored (`select-open.ts`). `open`,
 * `defaultOpen` and `onOpenChange` work as before.
 */
export function Select({ open: openProp, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof DesignSelect>) {
  const [own, setOwn] = useState(defaultOpen ?? false)
  const open = openProp ?? own
  const change = useCallback(
    (next: boolean) => {
      if (keepsSelectOpen(next, window.event?.type)) return
      setOwn(next)
      onOpenChange?.(next)
    },
    [onOpenChange]
  )
  return <DesignSelect {...props} open={open} onOpenChange={change} />
}

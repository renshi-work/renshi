import { useRef, useState, type ReactElement } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { labelReadable, opensIconOnlyTooltip } from '@/lib/icon-only-tooltip'

/**
 * Names a button that a narrow `@container` reduces to its icon, and only then. Read as the tooltip opens: its chevron
 * (`data-icon="inline-end"`) is hidden, or its label (`data-label`, if it has one) is cut to nothing readable.
 * `children` is the button, or the menu trigger around it.
 */
export function IconOnlyTooltip({ label, children }: { label: string; children: ReactElement }) {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const allowed = () => {
    const element = button.current
    if (!element) return false
    const text = element.querySelector('[data-label]')
    const unreadable = !!text && !labelReadable({ width: text.clientWidth, fullWidth: text.scrollWidth })
    return opensIconOnlyTooltip({
      iconOnly: unreadable || !element.querySelector('[data-icon="inline-end"]')?.checkVisibility(),
      menuOpen: element.ariaExpanded === 'true',
      hovered: element.matches(':hover'),
      focusVisible: element.matches(':focus-visible'),
      pointer: document.documentElement.hasAttribute('data-pointer')
    })
  }
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && allowed())}>
      {/* Radix closes only a tooltip already drawn: a press right after the hover would leave it behind the menu. */}
      <TooltipTrigger asChild ref={button} onPointerDown={() => setOpen(false)}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { shortcutLabel } from '@/lib/shortcuts'

/**
 * A toolbar control with the app's Tooltip instead of a `title` attribute.
 * A disabled button cannot be hovered, so the tooltip (usually the reason it
 * is disabled) is attached to a wrapper in that case. The tooltip opens above
 * by default: in the browser panel anything below the toolbar is covered by
 * the page's native view. Without a `tooltip` it is the plain button (its
 * `aria-label` names it): controls everyone knows from a browser carry none.
 */
export function ToolbarButton({
  tooltip,
  shortcut,
  side = 'top',
  disabled,
  children,
  ...props
}: ComponentProps<typeof Button> & {
  tooltip?: ReactNode
  /** Accelerator in `shared/core/shortcuts` form ("mod+alt+i"), shown as a key cap. */
  shortcut?: string
  side?: ComponentProps<typeof TooltipContent>['side']
}) {
  const button = (
    <Button variant="ghost" size="icon-sm" disabled={disabled} {...props}>
      {children}
    </Button>
  )
  if (!tooltip) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{disabled ? <span className="inline-flex">{button}</span> : button}</TooltipTrigger>
      <TooltipContent side={side}>
        {tooltip}
        {shortcut && <Kbd>{shortcutLabel(shortcut)}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * An action set in text, underlined in a muted colour (the board's Change, All and None; the chat's "Branched from"
 * link is the same): the size of the words around it unless `className` says otherwise.
 */
export function TextLink({ className, ...props }: Omit<ComponentProps<'button'>, 'type'>) {
  return (
    <button
      type="button"
      className={cn(
        'shrink-0 rounded-sm text-muted-foreground underline decoration-muted-foreground/40 underline-offset-3 outline-none hover:text-foreground hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
}

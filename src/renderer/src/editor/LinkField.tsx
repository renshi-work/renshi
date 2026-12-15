import { useState } from 'react'
import { LinkIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Separator } from '@renshi/design/components/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { shortcutLabel } from '@/lib/shortcuts'

/**
 * The address of a link, in the selection's toolbar and in a link's card: ↵ applies it (an empty one takes the link off),
 * Esc leaves it. `onRemove`: there is a link to take off.
 */
export function LinkField({ address, onApply, onRemove, onCancel, onLeft }: {
  address: string
  onApply: (typed: string) => void
  onRemove?: () => void
  onCancel?: () => void
  /** The field lost the focus. */
  onLeft?: () => void
}) {
  const [typed, setTyped] = useState(address)
  return (
    <div className="flex items-center gap-1 pl-1.5">
      <LinkIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        autoFocus
        value={typed}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onApply(typed)
          } else if (e.key === 'Escape' && onCancel) {
            e.preventDefault()
            onCancel()
          }
        }}
        onBlur={onLeft}
        spellCheck={false}
        placeholder="Paste a link"
        aria-label="Link address"
        className="h-7 w-80 min-w-0 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
      />
      <Kbd>{shortcutLabel('enter')}</Kbd>
      {onRemove && (
        <>
          <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />
          <Tooltip>
            <TooltipTrigger asChild>
              {/* The field keeps the focus, or it would close before the click. */}
              <Button variant="ghost" size="icon-sm" aria-label="Remove link" onMouseDown={(e) => e.preventDefault()} onClick={onRemove}>
                <Trash2Icon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">Remove link</TooltipContent>
          </Tooltip>
        </>
      )}
    </div>
  )
}

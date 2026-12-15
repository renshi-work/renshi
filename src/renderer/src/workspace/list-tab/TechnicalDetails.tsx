import { useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { cn } from '@/lib/utils'

/** What only a developer needs, folded at the end of an item's page (DetailBody). The content mounts when opened. */
export function TechnicalDetails({ defaultOpen = false, bare, children }: { defaultOpen?: boolean; /** Without its line and padding (PageDetails). */ bare?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('flex flex-col gap-3', !bare && 'border-t px-1.5 pt-3')}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex cursor-default items-center gap-1 self-start rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          Technical details
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3">{children}</CollapsibleContent>
    </Collapsible>
  )
}

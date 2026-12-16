import { useEffect, useRef, type ComponentProps } from 'react'
import { XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A second-level tab, in a `SubTabRow`: plain text, the shown one underlined, never filled (the header's tabs above it
 * are). The × keeps its place in every tab, so none changes width, and shows (and can be pressed) on the shown tab and
 * on a hovered one; without `onClose` there is none. Every other prop is the element's: what it is and does is its row's.
 */
export function SubTab({
  active,
  closeLabel,
  closeTabIndex,
  onClose,
  className,
  children,
  ...props
}: ComponentProps<'div'> & {
  active: boolean
  closeLabel?: string
  /** -1 in a `tablist`, where the × is no stop of its own. */
  closeTabIndex?: number
  onClose?: () => void
}) {
  const tab = useRef<HTMLDivElement>(null)
  // The shown tab stays in view when the row scrolls (a new page goes last).
  useEffect(() => {
    if (active) tab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  return (
    <div
      ref={tab}
      className={cn(
        'group/sub-tab relative flex h-full cursor-default items-center gap-1.5 rounded-md pr-1 pl-2 text-xs outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        active
          ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-t-xs after:bg-foreground'
          : 'text-muted-foreground hover:text-foreground',
        className
      )}
      {...props}
    >
      {children}
      {onClose && (
        <button
          type="button"
          tabIndex={closeTabIndex}
          aria-label={closeLabel}
          className={cn(
            '-ml-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
            !active && 'invisible group-hover/sub-tab:visible'
          )}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  )
}

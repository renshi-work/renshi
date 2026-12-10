import { useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRightIcon, PaperclipIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * One item of a workspace list (ListDetail): an optional picture or icon, the title with its
 * badges, an optional line of its own (a bar, a progress), then the facts and the time. It drags
 * into the composer; its actions live in the item's header, not on the row.
 */
export function ListRow({
  dragType,
  dragId,
  leading,
  icon,
  title,
  badges,
  state,
  facts,
  time,
  active,
  stacked,
  onSelect,
  children
}: {
  /** Drag-and-drop type and id the composer accepts. */
  dragType: string
  dragId: string
  /** A thumbnail or a large icon in front of the text. */
  leading?: ReactNode
  /** A small icon or dot in front of the title. */
  icon?: ReactNode
  title: string
  /** Status badges after the title. */
  badges?: ReactNode
  /** Going out with the next message (a paperclip after the title), or already sent (shown in the item's header only). */
  state?: 'attached' | 'sent' | null
  /** The quiet line under the title; spans in it may carry a color. */
  facts?: ReactNode
  time?: string
  active: boolean
  /** The row opens the item over the list: show a chevron. */
  stacked: boolean
  onSelect: () => void
  /** A line between the title and the facts. */
  children?: ReactNode
}) {
  const [dragging, setDragging] = useState(false)
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(dragType, dragId)
        e.dataTransfer.effectAllowed = 'copy'
        setDragging(true)
      }}
      onDragEnd={() => setDragging(false)}
      onClick={onSelect}
      aria-current={active || undefined}
      className={cn(
        'flex w-full min-w-0 cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50',
        active && 'bg-muted hover:bg-muted',
        dragging && 'opacity-50'
      )}
    >
      {leading}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-1.5 text-xs">
          {icon}
          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
          {state === 'attached' && <PaperclipIcon role="img" aria-label="Attached" className="size-3 shrink-0" />}
          {badges}
        </span>
        {children}
        {(facts || time) && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <span className="flex min-w-0 flex-1 items-center gap-1 truncate">{facts}</span>
            {time && <span className="shrink-0">{time}</span>}
          </span>
        )}
      </span>
      {stacked && <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />}
    </button>
  )
}

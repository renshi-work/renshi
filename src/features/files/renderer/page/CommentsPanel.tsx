import { useState, type CSSProperties, type ReactNode } from 'react'
import { MessageSquareTextIcon } from 'lucide-react'
import type { PageComment } from '../../shared'
import { cn } from '@/lib/utils'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Toggle } from '@renshi/design/components/toggle'

/**
 * The Comments side panel of a file: every thread in the order of the page (unresolved ones, or the
 * resolved ones with the toggle on). Clicking a thread shows its passage in the page; the thread
 * itself (reply, resolve, ⋯) is the same card as in the popover.
 */
export function CommentsPanel({
  comments,
  active,
  renderThread,
  onPick,
  findBottom
}: {
  /** In the order of the page. */
  comments: PageComment[]
  /** The one open in the page, or just picked here. */
  active: string | null
  renderThread: (comment: PageComment) => ReactNode
  /** Scrolls the page to the thread's passage. */
  onPick: (comment: PageComment) => void
  /** Where the find widget ends, in px from the pane's top: the panel starts there in a pane too narrow for both. */
  findBottom: number
}) {
  const [resolvedOnly, setResolvedOnly] = useState(false)
  const resolved = comments.filter((c) => c.status === 'resolved')
  const shown = resolvedOnly ? resolved : comments.filter((c) => c.status !== 'resolved')

  return (
    // Beside the page when the pane has room for both (the parent is the container); over it, from the right, when not.
    <aside
      style={{ '--find-bottom': `${findBottom}px` } as CSSProperties}
      className="absolute inset-y-0 right-0 z-10 flex w-82 max-w-full shrink-0 flex-col border-l bg-background shadow-lg @max-xl:top-(--find-bottom) @2xl:static @2xl:w-80 @2xl:shadow-none"
      aria-label="Comments"
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <span className="min-w-0 flex-1 truncate text-xs font-medium">Comments</span>
        <Toggle size="sm" pressed={resolvedOnly} onPressedChange={setResolvedOnly} aria-label="Show resolved comments" className="text-xs">
          Resolved{resolved.length > 0 && <span className="tabular-nums">{resolved.length}</span>}
        </Toggle>
      </div>
      {shown.length === 0 ? (
        <Empty className="border-none">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquareTextIcon />
            </EmptyMedia>
            <EmptyTitle>{resolvedOnly ? 'No resolved comments' : 'No comments yet'}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          {/* ScrollArea lays its content out as a table that grows to the longest line; the panel's width holds the cards. */}
          <div className="flex flex-col gap-2 p-2 contain-inline-size">
            {shown.map((c) => (
              // Clicking in a thread, but on what acts or takes text in it, also brings its passage into view.
              <div key={c.id} className={cn('rounded-lg border bg-card shadow-xs', active === c.id && 'border-ring ring-1 ring-ring')} onClick={(e) => !(e.target as Element).closest('button, textarea') && onPick(c)}>
                {renderThread(c)}
              </div>
            ))}
          </div>
        </ScrollArea>
      )}
    </aside>
  )
}

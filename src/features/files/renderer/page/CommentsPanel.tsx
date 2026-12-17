import type { ReactNode } from 'react'
import { MessageSquareTextIcon } from 'lucide-react'
import type { PageComment } from '../../shared'
import { cn } from '@/lib/utils'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Toggle } from '@renshi/design/components/toggle'

/** The threads the panel lists: the unresolved ones, or the resolved ones with its toggle on. */
export const shownComments = (comments: PageComment[], resolvedOnly: boolean): PageComment[] => comments.filter((c) => (c.status === 'resolved') === resolvedOnly)

/**
 * The Comments panel of a file, beside or under the text, never over it (`commentsLayout`): every thread in the order
 * of the page (`shownComments`). Clicking a thread shows its passage in the page; the thread itself (reply, resolve, ⋯)
 * is the same card as in the popover.
 */
export function CommentsPanel({
  comments,
  active,
  renderThread,
  onPick,
  resolvedOnly,
  onResolvedOnly,
  topLine,
  short = false
}: {
  /** In the order of the page. */
  comments: PageComment[]
  /** The one open in the page, or just picked here. */
  active: string | null
  renderThread: (comment: PageComment) => ReactNode
  /** Scrolls the page to the thread's passage. */
  onPick: (comment: PageComment) => void
  /** The page keeps the toggle: an empty list under the text takes less room. */
  resolvedOnly: boolean
  onResolvedOnly: (resolvedOnly: boolean) => void
  /** A line on top: beside the text, under the file's header, or under the text with no edge to drag. */
  topLine: boolean
  /** A short block under the text: the empty state on one line. */
  short?: boolean
}) {
  const resolved = comments.filter((c) => c.status === 'resolved')
  const shown = shownComments(comments, resolvedOnly)

  return (
    <aside className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-sidebar', topLine && 'border-t')} aria-label="Comments">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <span className="min-w-0 flex-1 truncate text-xs font-medium">Comments</span>
        <Toggle size="sm" pressed={resolvedOnly} onPressedChange={onResolvedOnly} aria-label="Show resolved comments">
          <span className="flex items-center gap-1 text-xs">
            Resolved{resolved.length > 0 && <span className="tabular-nums">{resolved.length}</span>}
          </span>
        </Toggle>
      </div>
      {shown.length === 0 ? (
        <Empty className={cn(short && 'p-0')}>
          <EmptyHeader className={cn(short && 'flex-row')}>
            <EmptyMedia variant="icon" className={cn(short && 'mb-0')}>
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

import type { MouseEvent } from 'react'
import { Badge, cn } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { CheckIcon, PaperclipIcon, StarIcon } from 'lucide-react'
import { listTime } from './format'
import { rowItem } from './items'
import { SessionDot } from './parts'
import { useMail } from './shell'
import type { ListRow } from './types'

/**
 * One conversation in the list (`mail.js` `row()`): one button, nothing to press inside. Its lead is the unread dot, or a
 * check box in select mode; then who, how many, a linked session, a clip, a star, when; the subject; how it starts.
 * Dragged onto a chat's message box it becomes the conversation's item.
 */
export function MailRow({ row, onPress }: { row: ListRow; onPress: (row: ListRow, e: MouseEvent) => void }) {
  const m = useMail()
  const open = m.thread === row.thread
  const selected = m.selection.includes(row.thread)
  const focused = !m.thread && m.focus === row.thread
  const session = m.sessionsOf(row.thread)[0]
  const quiet = open || selected ? 'text-muted-foreground-strong' : 'text-muted-foreground'
  const who = row.to ? `To ${row.people}` : row.people
  return (
    <button
      type="button"
      data-thread={row.thread}
      aria-current={open ? 'true' : undefined}
      aria-pressed={m.selecting ? selected : undefined}
      {...draggable(rowItem(row, m.placeName, m.pathOf(row.thread)))}
      className={cn(
        'flex w-full cursor-default border-b py-2.5 pr-4 text-left text-sm select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
        open || selected ? 'bg-accent' : focused ? 'bg-muted' : 'hover:bg-muted/50'
      )}
      onClick={(e) => onPress(row, e)}
    >
      <span className="flex h-5 w-7 shrink-0 items-center justify-center">
        {m.selecting ? (
          <span
            aria-hidden
            className={cn('flex size-4 items-center justify-center rounded-sm border', selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}
          >
            {selected && <CheckIcon className="size-3" strokeWidth={3} />}
          </span>
        ) : (
          row.unread && (
            <span className="size-2 rounded-full bg-primary">
              <span className="sr-only">Unread</span>
            </span>
          )
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5">
          <span className={cn('flex-1 truncate', row.unread ? 'font-semibold' : quiet)}>{who || 'No one'}</span>
          {row.count > 1 && <span className={cn('shrink-0 text-xs tabular-nums', quiet)}>{row.count}</span>}
          {session && (
            <>
              <SessionDot session={session} />
              <span className="sr-only">Has a session</span>
            </>
          )}
          {row.attachments && <PaperclipIcon className={cn('size-3 shrink-0', quiet)} aria-label="Attachments" />}
          {row.starred && <StarIcon className="size-3 shrink-0 fill-warning text-warning" aria-label="Starred" />}
          {row.where && (
            <Badge variant="secondary" className="max-w-30 shrink-0 truncate px-1.5 font-normal">
              {row.where}
            </Badge>
          )}
          <span className={cn('shrink-0 text-xs tabular-nums', quiet)}>{listTime(row.at)}</span>
        </span>
        <span className={cn('truncate', row.unread && 'font-medium', !row.subject.trim() && quiet)}>{row.subject.trim() || 'No subject'}</span>
        <span className={cn('min-h-4 truncate text-xs', quiet)}>
          {row.draft && <span className="font-medium text-foreground">Draft </span>}
          {row.snippet}
        </span>
      </span>
    </button>
  )
}

import type { MouseEvent } from 'react'
import { Badge, cn } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { CheckIcon, PaperclipIcon, StarIcon } from 'lucide-react'
import { listTime } from './format'
import { rowItem } from './items'
import { MailboxMark, SessionDot } from './parts'
import { useMail } from './shell'
import type { ListRow } from './types'

/**
 * One conversation in the list (`mail.js` `row()`). Its lead is the unread dot; hovered, or once one row is ticked, a
 * check box that ticks without opening. Then who, how many, a linked session, a clip, a star, its mailbox's initial
 * (several mailboxes listed together), when; the subject; how it starts. Dragged onto a chat's message box it becomes
 * the conversation's item, or the selection's when it is ticked with others.
 */
export function MailRow({ row, onPress, onTick }: { row: ListRow; onPress: (row: ListRow, e: MouseEvent) => void; onTick: (row: ListRow, e: MouseEvent) => void }) {
  const m = useMail()
  const open = m.thread === row.thread
  const selected = m.isSelected(row.thread)
  const focused = !m.thread && m.focus === row.thread
  const unticked = m.onlySelected && !selected
  const session = m.sessionsOf(row.thread)[0]
  const quiet = open || selected ? 'text-muted-foreground-strong' : 'text-muted-foreground'
  const who = row.to ? `To ${row.people}` : row.people
  const mailbox = m.several && m.place.account === undefined ? m.accountOf(row.account) : undefined
  const item = selected && m.count > 1 ? m.selectionItem() : rowItem(row, m.placeName, m.pathOf(row.thread), m.several ? m.accountOf(row.account)?.address : undefined)
  return (
    <div data-thread={row.thread} className={cn('group/row relative shrink-0', unticked && 'opacity-60')} {...draggable(item)}>
      <button
        type="button"
        aria-current={open ? 'true' : undefined}
        aria-pressed={m.selecting ? selected : undefined}
        className={cn(
          'flex w-full cursor-default border-b py-2.5 pr-4 pl-7 text-left text-sm select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
          open || selected ? 'bg-accent' : focused ? 'bg-muted' : 'hover:bg-muted/50'
        )}
        onClick={(e) => onPress(row, e)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5">
            <span className={cn('flex-1 truncate', row.unread ? 'font-semibold' : quiet)}>{who || 'No one'}</span>
            {unticked && (
              <Badge variant="secondary" className="shrink-0 px-1.5">
                Unticked
              </Badge>
            )}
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
            {mailbox && <MailboxMark account={mailbox} />}
            <span className={cn('min-w-9.5 shrink-0 text-right text-xs tabular-nums', quiet)}>{listTime(row.at)}</span>
          </span>
          <span className={cn('truncate', row.unread && 'font-medium', !row.subject.trim() && quiet)}>{row.subject.trim() || 'No subject'}</span>
          <span className={cn('min-h-4 truncate text-xs', quiet)}>
            {row.sending ? <span className="font-medium text-foreground">Sending… </span> : row.draft && <span className="font-medium text-foreground">Draft </span>}
            {row.snippet}
          </span>
        </span>
      </button>
      {/* The lead, over the row's padding: the unread dot, a check box when hovered or while selecting. */}
      <span className="pointer-events-none absolute top-2.5 left-0 flex h-5 w-7 items-center justify-center">
        {row.unread && (
          <span className={cn('size-2 rounded-full bg-primary', m.selecting ? 'hidden' : 'group-hover/row:hidden')}>
            <span className="sr-only">Unread</span>
          </span>
        )}
        <button
          type="button"
          role="checkbox"
          tabIndex={-1}
          aria-checked={selected}
          aria-label={selected ? 'Untick' : 'Tick'}
          className={cn(
            'pointer-events-auto size-4 items-center justify-center rounded-sm border',
            selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background',
            m.selecting ? 'flex' : 'hidden group-hover/row:flex'
          )}
          onClick={(e) => {
            e.stopPropagation()
            onTick(row, e)
          }}
        >
          {selected && <CheckIcon className="size-3" strokeWidth={3} />}
        </button>
      </span>
    </div>
  )
}

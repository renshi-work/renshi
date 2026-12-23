import type { ReactNode } from 'react'
import { Badge, cn, Item, ItemActions, ItemContent, ItemTitle } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { format } from 'date-fns'
import { ticketItem } from './items'
import { TicketContextMenu, type Ranked } from './menu'
import { PersonMark, StatusMark, TypeMark } from './parts'
import { SessionsMark } from './sessions'
import { useApp } from './shared'
import type { Ticket } from './types'

/** What ends the rows of a list: each ticket's last change, or its points. */
export type RowEnd = 'date' | 'points'

/** What a list that ranks (the backlog) gives its rows. */
export interface RowPlace {
  ranked?: Ranked
  /** Being dragged: faded where it was. */
  lifted?: boolean
  /** Where a dragged ticket would land, next to this one. */
  line?: 'before' | 'after'
  /** Dragging it in the list, besides onto a chat. */
  onLift?: () => void
  onDrop?: () => void
}

export function TicketRow({ ticket, status, end, narrow, onOpen, place = {} }: { ticket: Ticket; status?: boolean; end: RowEnd; narrow: boolean; onOpen: () => void; place?: RowPlace }) {
  const { sessions, focus } = useApp()
  const focused = focus === ticket.key
  // Dragged onto a chat's message box, the ticket becomes an attachment there.
  const toChat = draggable(ticketItem(ticket))
  return (
    <TicketContextMenu ticket={ticket} ranked={place.ranked}>
      <Item
        {...toChat}
        size="xs"
        variant={focused ? 'muted' : 'default'}
        data-ticket={ticket.key}
        aria-current={focused || undefined}
        draggable
        onDragStart={(e) => {
          toChat.onDragStart(e)
          if (!place.onLift) return
          e.dataTransfer.effectAllowed = 'copyMove'
          place.onLift()
        }}
        onDragEnd={() => {
          toChat.onDragEnd()
          place.onDrop?.()
        }}
        className={cn('relative min-h-9 cursor-default flex-nowrap rounded-none border-b-border/60 px-3 py-1 hover:bg-muted/50', place.lifted && 'opacity-40')}
        onClick={onOpen}
      >
        {place.line && <span aria-hidden className={cn('pointer-events-none absolute inset-x-0 z-1 h-0.5 bg-info', place.line === 'before' ? '-top-px' : '-bottom-px')} />}
        <TypeMark type={ticket.type} />
        <span className="w-20 shrink-0 truncate font-mono text-xs text-muted-foreground">{ticket.key}</span>
        <ItemContent className="min-w-0">
          <ItemTitle className="block w-full min-w-0 truncate font-normal">{ticket.title}</ItemTitle>
          {ticket.match && <span className="truncate text-xs text-muted-foreground">{ticket.match}</span>}
        </ItemContent>
        <ItemActions className="gap-2">
          <SessionsMark linked={sessions.get(ticket.id)} small={narrow} />
          {ticket.parent && !narrow && (
            <Badge variant="outline" className="max-w-44 font-normal text-muted-foreground">
              <span className="truncate">{ticket.parent.title}</span>
            </Badge>
          )}
          {status && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-label={narrow ? ticket.status.name : undefined}>
              <StatusMark status={ticket.status} />
              {!narrow && <span className="max-w-32 truncate">{ticket.status.name}</span>}
            </span>
          )}
          <PersonMark person={ticket.assignee} />
          {end === 'points' ? (
            <RowFact className="w-6">{ticket.points ?? '–'}</RowFact>
          ) : (
            !narrow && <RowFact className="w-11">{format(new Date(ticket.updated), 'MMM d')}</RowFact>
          )}
        </ItemActions>
      </Item>
    </TicketContextMenu>
  )
}

const RowFact = ({ className, children }: { className: string; children: ReactNode }) => (
  <span className={cn('shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums', className)}>{children}</span>
)

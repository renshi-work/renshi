import { useRef, useState, type DragEvent } from 'react'
import { Button, cn, toast, ToggleGroup, ToggleGroupItem } from '@renshi/ui'
import { draggable, useStored } from '@renshi/app'
import { ticketItem } from './items'
import { TicketContextMenu } from './menu'
import { statusColumns } from './listing'
import { useScrollToFocus } from './list'
import { Refusal, StatusButton, useMover } from './moves'
import { attempt, PersonMark, TypeMark } from './parts'
import { SessionsMark } from './sessions'
import { useApp, useOpenTicket } from './shared'
import type { Column, Move, Ticket } from './types'

/** A card being dragged, and the moves the workflow allows it once Jira has said so. */
interface Lifted {
  ticket: Ticket;
  moves?: Move[];
}

/** The same tickets as the list, in columns: the Jira board's own, else one per status. One at a time when narrow. */
export function Board({
  view,
  name,
  tickets,
  columns,
  narrow,
}: {
  view: string;
  name: string;
  tickets: Ticket[];
  columns?: Column[];
  narrow: boolean;
}) {
  const { focus } = useApp()
  const { movesOf, offer } = useMover()
  // Folded or opened by hand; untouched, an empty column is folded.
  const [folds, setFolds] = useStored<Record<string, boolean>>('folds', {})
  const [picked, setPicked] = useState<string>()
  const [lifted, setLifted] = useState<Lifted | null>(null)
  const [over, setOver] = useState<string>()
  const moves = useRef<Promise<Move[]>>(Promise.resolve([]))
  useScrollToFocus(focus)

  const all = (columns ?? statusColumns(tickets)).map((column) => {
    const order = column.statusIds
    const held = tickets
      .filter((t) => order.includes(t.status.id))
      .sort((a, b) => order.indexOf(a.status.id) - order.indexOf(b.status.id))
    return { ...column, tickets: held }
  })
  const open = useOpenTicket(
    name,
    all.flatMap((c) => c.tickets.map((t) => t.key)),
  )

  const lift = (ticket: Ticket) => {
    moves.current = attempt(() => movesOf(ticket)).then((m) => m.value ?? [])
    // After the browser took its picture of the card.
    setTimeout(() => setLifted({ ticket }))
    void moves.current.then((allowed) =>
      setLifted(
        (l) =>
          l && (l.ticket.id === ticket.id ? { ticket, moves: allowed } : l),
      ),
    )
  }
  const drop = (column: Column) => {
    const ticket = lifted!.ticket
    setLifted(null)
    void moves.current.then((allowed) => {
      const here = allowed.filter((m) => column.statusIds.includes(m.to.id))
      if (here.length) offer(ticket, here)
      else
        toast.error(
          `${ticket.key} cannot move to ${column.name} from ${ticket.status.name}`,
        )
    })
  }
  const card = (ticket: Ticket) => (
    <TicketCard
      key={ticket.id}
      ticket={ticket}
      lifted={lifted?.ticket.id === ticket.id}
      onOpen={() => open(ticket.key)}
      onLift={() => lift(ticket)}
      onDrop={() => {
        setLifted(null)
        setOver(undefined)
      }}
    />
  )

  if (narrow) {
    const shown =
      all.find((c) => c.name === picked) ??
      all.find((c) => c.tickets.some((t) => t.key === focus)) ??
      all.find((c) => c.tickets.length) ??
      all[0]
    return (
      <>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={shown?.name}
          onValueChange={(v) => v && setPicked(v)}
          className="scrollbar-none w-full shrink-0 overflow-x-auto border-b px-3 py-2"
        >
          {all.map((c) => (
            <ToggleGroupItem
              key={c.name}
              value={c.name}
              className="font-normal"
            >
              {c.name}
              <span className="text-muted-foreground tabular-nums">
                {c.tickets.length}
              </span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5">
          {shown?.tickets.map(card)}
          {!shown?.tickets.length && (
            <span className="py-4 text-sm text-muted-foreground">
              No ticket here
            </span>
          )}
        </div>
      </>
    )
  }

  return (
    // One scroll for the whole board, both ways; each column as tall as its cards, its name staying on top.
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex min-h-full w-max min-w-full gap-2 px-3 py-2.5">
        {all.map((column) => {
          const id = `${view}:${column.name}`
          const folded = folds[id] ?? !column.tickets.length
          const own =
            !!lifted && column.statusIds.includes(lifted.ticket.status.id)
          const closed =
            !!lifted &&
            !own &&
            !!lifted.moves &&
            !lifted.moves.some((m) => column.statusIds.includes(m.to.id))
          const target = lifted && !own && !closed
          const dropProps = {
            onDragOver: (e: DragEvent) => {
              if (!target) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (over !== column.name) setOver(column.name)
            },
            onDragLeave: (e: DragEvent) =>
              !e.currentTarget.contains(e.relatedTarget as Node | null) &&
              setOver(undefined),
            onDrop: (e: DragEvent) => {
              if (!target) return
              e.preventDefault()
              setOver(undefined)
              drop(column)
            },
          }
          const look = cn(
            'rounded-lg bg-muted/50 transition-opacity',
            closed && 'opacity-40',
            target && over === column.name && 'ring-2 ring-ring ring-inset',
          )
          const fold = () => setFolds({ ...folds, [id]: !folded })
          if (folded)
            return (
              <button
                key={column.name}
                aria-label={`Show ${column.name}`}
                className={cn(
                  look,
                  'flex w-9 shrink-0 flex-col items-center gap-2.5 py-2.5 text-xs text-muted-foreground hover:text-foreground',
                )}
                onClick={fold}
                {...dropProps}
              >
                <span className="tabular-nums">{column.tickets.length}</span>
                <span className="whitespace-nowrap [writing-mode:vertical-rl]">
                  {column.name}
                </span>
              </button>
            )
          return (
            <section
              key={column.name}
              className={cn(look, 'flex w-72 shrink-0 flex-col')}
              {...dropProps}
            >
              {/* Opaque while cards pass under it: the page's colour, then the column's. */}
              <div className="sticky top-0 z-1 rounded-t-lg bg-background">
                <div className="rounded-t-lg bg-muted/50">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Fold ${column.name}`}
                    className="h-8 w-full justify-start gap-2"
                    onClick={fold}
                  >
                    <span className="truncate">{column.name}</span>
                    <span className="font-normal text-muted-foreground tabular-nums">
                      {column.tickets.length}
                    </span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5 px-1.5 pb-1.5">
                {column.tickets.map(card)}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function TicketCard({
  ticket,
  lifted,
  onOpen,
  onLift,
  onDrop,
}: {
  ticket: Ticket;
  lifted: boolean;
  onOpen: () => void;
  onLift: () => void;
  onDrop: () => void;
}) {
  const { sessions, focus } = useApp()
  // A card goes to a column, or to a chat as any ticket does.
  const toChat = draggable(ticketItem(ticket))
  return (
    <TicketContextMenu ticket={ticket}>
      <div
        {...toChat}
        role="button"
        tabIndex={0}
        data-ticket={ticket.key}
        aria-current={focus === ticket.key || undefined}
        draggable
        onDragStart={(e) => {
          toChat.onDragStart(e)
          e.dataTransfer.effectAllowed = 'copyMove'
          onLift()
        }}
        onDragEnd={() => {
          toChat.onDragEnd()
          onDrop()
        }}
        onClick={onOpen}
        onKeyDown={(e) =>
          e.key === 'Enter' && e.target === e.currentTarget && onOpen()
        }
        className={cn(
          'flex shrink-0 cursor-default flex-col gap-1.5 rounded-lg border bg-card p-2 text-sm outline-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring',
          lifted && 'opacity-45',
        )}
      >
        <div className="flex items-center gap-1.5">
          <TypeMark type={ticket.type} />
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
            {ticket.key}
          </span>
          <PersonMark person={ticket.assignee} />
        </div>
        <span className="line-clamp-3 leading-snug">{ticket.title}</span>
        <div className="flex items-center justify-between gap-1">
          <StatusButton ticket={ticket} small />
          <SessionsMark linked={sessions.get(ticket.id)} small />
        </div>
        <Refusal ticket={ticket} small />
      </div>
    </TicketContextMenu>
  )
}

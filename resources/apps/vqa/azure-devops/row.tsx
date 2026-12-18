import type { ReactNode } from 'react'
import { cn, Item, ItemActions, ItemContent, ItemTitle } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { format } from 'date-fns'
import { ChevronRightIcon } from 'lucide-react'
import { workItemItem } from './items'
import { ItemContextMenu, type Ranked } from './menu'
import { PersonMark, PRIORITIES, PriorityMark, SEVERITIES, SeverityMark, StateMark, TypeMark } from './parts'
import { SessionsMark } from './sessions'
import { indent } from './listing'
import { howOf, type How } from './panel'
import { useApp } from './shared'
import type { Column, View, WorkItem } from './types'
import { Badge, Button } from './ui'

/** What ends the rows of a list: each work item's last change, or its effort. */
export type RowEnd = 'date' | 'effort'

/** What a list that ranks (the backlog) gives its rows. */
export interface RowPlace {
  ranked?: Ranked
  /** Being dragged: faded where it was. */
  lifted?: boolean
  /** Where a dragged work item would land, next to this one. */
  line?: 'before' | 'after'
  /** Dragging it in the list, besides onto a chat. */
  onLift?: () => void
  onDrop?: () => void
}

/** A row's or a heading's chevron: what is under it shown or folded. */
export const FoldButton = ({ folded, onFold, name }: { folded: boolean; onFold: () => void; name: string }) => (
  <Button
    size="icon-xs"
    variant="ghost"
    className="size-5 shrink-0"
    aria-label={`${folded ? 'Expand' : 'Collapse'} ${name}`}
    aria-expanded={!folded}
    onClick={(e) => {
      e.stopPropagation()
      onFold()
    }}
  >
    <ChevronRightIcon className={cn('transition-transform', !folded && 'rotate-90')} />
  </Button>
)
/** Where a fold button would be, on a row with nothing under it, so the rows of a tree line up. */
export const FoldSpace = () => <span aria-hidden className="size-5 shrink-0" />

/** In a hierarchy, what is under a row: shown or folded; `null`: nothing. */
export type RowFold = { folded: boolean; onFold: () => void } | null

/** `hidden`: the columns the view leaves out; `depth`: in a hierarchy, how far below the top it is (indented); `fold`: there, its chevron. */
export function ItemRow({
  item,
  state,
  end,
  hidden = [],
  narrow,
  onOpen,
  place = {},
  depth,
  fold
}: {
  item: WorkItem
  state?: boolean
  end: RowEnd
  hidden?: View['hidden']
  narrow: boolean
  /** A click: the user's way, or the other one (panel.tsx). */
  onOpen: (how?: How) => void
  place?: RowPlace
  depth?: number
  fold?: RowFold
}) {
  const { sessions, focus } = useApp()
  const focused = focus === item.id
  const shows = (c: Column) => !hidden.includes(c)
  // Dragged onto a chat's message box, the work item becomes an attachment there.
  const toChat = draggable(workItemItem(item))
  return (
    <ItemContextMenu item={item} ranked={place.ranked} onOpen={onOpen}>
      <Item
        size="xs"
        variant={focused ? 'muted' : 'default'}
        data-item={item.id}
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
        className={cn('relative min-h-9 cursor-default flex-nowrap rounded-none border-b-border/60 px-3 py-1 hover:bg-muted/50', !!depth && indent(depth), place.lifted && 'opacity-40')}
        onClick={(e) => onOpen(howOf(e))}
      >
        {place.line && <span aria-hidden className={cn('pointer-events-none absolute inset-x-0 z-1 h-0.5 bg-info', place.line === 'before' ? '-top-px' : '-bottom-px')} />}
        {fold !== undefined && (fold ? <FoldButton folded={fold.folded} onFold={fold.onFold} name={item.title} /> : <FoldSpace />)}
        {shows('priority') && (
          // Its place kept when it has none, so the rows line up.
          <span className="flex size-4 shrink-0" title={item.priority !== undefined ? `Priority ${item.priority}` : undefined}>
            {item.priority !== undefined && <PriorityMark value={String(item.priority)} values={PRIORITIES} />}
          </span>
        )}
        <TypeMark type={item.type} />
        <span className="w-14 shrink-0 truncate font-mono text-muted-foreground tabular-nums">{item.id}</span>
        <ItemContent className="min-w-0">
          <ItemTitle className="block w-full min-w-0 truncate font-normal">{item.title}</ItemTitle>
        </ItemContent>
        <ItemActions className="gap-2">
          {/* First after the title: only bugs have one, and the rest keeps its place without it. */}
          {shows('severity') && item.severity && (
            <span className="flex items-center gap-1.5 text-muted-foreground" title={`Severity ${item.severity}`} aria-label={`Severity ${item.severity}`}>
              <SeverityMark value={item.severity} values={SEVERITIES} />
              {!narrow && <span className="max-w-24 truncate">{item.severity.replace(/^\d+\s*-\s*/, '')}</span>}
            </span>
          )}
          {shows('sessions') && <SessionsMark linked={sessions.get(String(item.id))} small={narrow} />}
          {!narrow &&
            shows('tags') &&
            item.tags.slice(0, 2).map((t) => (
              <Badge key={t} variant="outline" className="max-w-32 font-normal text-muted-foreground">
                <span className="truncate">{t}</span>
              </Badge>
            ))}
          {state && shows('state') && (
            <span className="flex items-center gap-1.5 text-muted-foreground" aria-label={narrow ? item.state.name : undefined}>
              <StateMark state={item.state} />
              {!narrow && <span className="max-w-32 truncate">{item.state.name}</span>}
            </span>
          )}
          {shows('assignee') && <PersonMark person={item.assignee} />}
          {end === 'effort'
            ? shows('effort') && <RowFact className="w-6">{item.effort ?? '–'}</RowFact>
            : !narrow && shows('changed') && <RowFact className="w-11">{format(new Date(item.changed), 'MMM d')}</RowFact>}
        </ItemActions>
      </Item>
    </ItemContextMenu>
  )
}

const RowFact = ({ className, children }: { className: string; children: ReactNode }) => (
  <span className={cn('shrink-0 text-right whitespace-nowrap text-muted-foreground tabular-nums', className)}>{children}</span>
)

import type { ReactNode } from 'react'
import { Badge, cn, Item, ItemActions, ItemContent, ItemTitle } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { format } from 'date-fns'
import { workItemItem } from './items'
import { ItemContextMenu, type Ranked } from './menu'
import { PersonMark, StateMark, TypeMark } from './parts'
import { SessionsMark } from './sessions'
import { indent } from './listing'
import { useApp } from './shared'
import type { WorkItem } from './types'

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

/** `depth`: in a hierarchy, how far below the top it is (indented). */
export function ItemRow({
  item,
  state,
  end,
  narrow,
  onOpen,
  place = {},
  depth
}: {
  item: WorkItem
  state?: boolean
  end: RowEnd
  narrow: boolean
  onOpen: () => void
  place?: RowPlace
  depth?: number
}) {
  const { sessions, focus } = useApp()
  const focused = focus === item.id
  // Dragged onto a chat's message box, the work item becomes an attachment there.
  const toChat = draggable(workItemItem(item))
  return (
    <ItemContextMenu item={item} ranked={place.ranked}>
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
        className={cn('relative min-h-9 cursor-default flex-nowrap rounded-none border-b-border/60 px-3 py-1 hover:bg-muted/50', place.lifted && 'opacity-40')}
        style={depth ? { paddingInlineStart: indent(depth) } : undefined}
        onClick={onOpen}
      >
        {place.line && <span aria-hidden className={cn('pointer-events-none absolute inset-x-0 z-1 h-0.5 bg-info', place.line === 'before' ? '-top-px' : '-bottom-px')} />}
        <TypeMark type={item.type} />
        <span className="w-14 shrink-0 truncate font-mono text-xs text-muted-foreground tabular-nums">{item.id}</span>
        <ItemContent className="min-w-0">
          <ItemTitle className="block w-full min-w-0 truncate font-normal">{item.title}</ItemTitle>
        </ItemContent>
        <ItemActions className="gap-2">
          <SessionsMark linked={sessions.get(String(item.id))} small={narrow} />
          {!narrow &&
            item.tags.slice(0, 2).map((t) => (
              <Badge key={t} variant="outline" className="max-w-32 font-normal text-muted-foreground">
                <span className="truncate">{t}</span>
              </Badge>
            ))}
          {state && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-label={narrow ? item.state.name : undefined}>
              <StateMark state={item.state} />
              {!narrow && <span className="max-w-32 truncate">{item.state.name}</span>}
            </span>
          )}
          <PersonMark person={item.assignee} />
          {end === 'effort' ? (
            <RowFact className="w-6">{item.effort ?? '–'}</RowFact>
          ) : (
            !narrow && <RowFact className="w-11">{format(new Date(item.changed), 'MMM d')}</RowFact>
          )}
        </ItemActions>
      </Item>
    </ItemContextMenu>
  )
}

const RowFact = ({ className, children }: { className: string; children: ReactNode }) => (
  <span className={cn('shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums', className)}>{children}</span>
)

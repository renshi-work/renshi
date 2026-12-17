import { Fragment, useRef, useState, type DragEvent } from 'react'
import { format } from 'date-fns'
import { cn, toast, ToggleGroup } from '@renshi/ui'
import { draggable, useStored } from '@renshi/app'
import { ChevronRightIcon } from 'lucide-react'
import { ado } from './data'
import { workItemItem } from './items'
import { boardColumns, groupItems, inTreeOrder, lanesOf, queryKey, sortItems, type ItemGroup } from './listing'
import { Ancestors, GroupLabel, useParents, useScrollToFocus } from './list'
import { ItemContextMenu } from './menu'
import { howOf, type How } from './panel'
import { attempt, StateMark, TypeMark } from './parts'
import { CardAssignee, CardEffort, CardPriority, CardSeverity, CardTags, useCardEdits } from './card-fields'
import { SessionsMark } from './sessions'
import { useApp, useOpenItem } from './shared'
import { StateButton, useLoaded, useSetState } from './states'
import type { CardField, Grouping, Query, Sort, State, View, WorkItem } from './types'
import { Button, ToggleGroupItem } from './ui'

/** A card being dragged, and the states its type may take once Azure DevOps has said so. */
interface Lifted {
  item: WorkItem
  states?: State[]
}

/**
 * The same work items as the list, in a column per state: every state of the types the view may show, by category
 * (Proposed to Removed), those the view hides (Display) left out. A card dropped on a column takes that state, when its
 * type has it. One column at a time when narrow. Grouped by parent, type or person, each group is a lane across the
 * columns; a card moves within its own lane. Removed work items are left out of the lists: a card dropped on Removed
 * stays there until the list is read again. Each column's cards in the view's order (`sort`), each showing the fields
 * the view does not hide.
 */
export function Board({
  view,
  name,
  query,
  items: listed,
  group,
  hidden,
  sort,
  narrow
}: {
  view: string
  name: string
  query: Query
  items: WorkItem[]
  group: Grouping
  hidden: View['hidden']
  sort: Sort
  narrow: boolean
}) {
  const { focus, scope } = useApp()
  const setState = useSetState()
  // Folded or opened by hand; untouched, an empty column is folded and a lane open.
  const [folds, setFolds] = useStored<Record<string, boolean>>('folds', {})
  const [picked, setPicked] = useState<string>()
  const [lifted, setLifted] = useState<Lifted | null>(null)
  const [over, setOver] = useState<string>()
  const states = useRef<Promise<State[]>>(Promise.resolve([]))
  useScrollToFocus(focus)

  // Sorted once: lanes and columns keep the order they are given.
  const items = sortItems(listed, sort)
  const lanesBy = lanesOf(group)
  const parentOf = useParents(lanesBy === 'parent' ? items : [])
  const lanes: ItemGroup[] = lanesBy === 'none' ? [{ key: 'all', items }] : lanesBy === 'parent' ? inTreeOrder(groupItems(items, 'parent'), items, parentOf) : groupItems(items, lanesBy)
  // Until Azure DevOps says the types' states, the work items' own.
  const known = useLoaded(() => ado.boardStates(query, scope!), `${queryKey(query)}:${JSON.stringify(scope)}`, !!scope)
  const all = boardColumns(known?.value ?? [], items, hidden).map((s) => ({ ...s, items: items.filter((i) => i.state.name === s.name) }))
  type Column = (typeof all)[number]
  const cell = (lane: ItemGroup, c: Column) => lane.items.filter((i) => i.state.name === c.name)
  const open = useOpenItem(
    name,
    lanes.flatMap((lane) => all.flatMap((c) => cell(lane, c).map((i) => i.id)))
  )
  const laneOf = (item: WorkItem) => lanes.find((lane) => lane.items.some((i) => i.id === item.id))?.key

  const lift = (item: WorkItem) => {
    states.current = attempt(() => ado.states(item)).then((s) => s.value ?? [])
    // After the browser took its picture of the card.
    setTimeout(() => setLifted({ item }))
    void states.current.then((allowed) => setLifted((l) => l && (l.item.id === item.id ? { item, states: allowed } : l)))
  }
  const drop = (column: string) => {
    const item = lifted!.item
    setLifted(null)
    void states.current.then((allowed) => {
      const to = allowed.find((s) => s.name === column)
      if (to) void setState(item, to)
      else toast.error(`A ${item.type.name} has no state ${column}`)
    })
  }
  const card = (item: WorkItem) => (
    <ItemCard
      key={item.id}
      item={item}
      hidden={hidden}
      lifted={lifted?.item.id === item.id}
      onOpen={(how) => open(item.id, how)}
      onLift={() => lift(item)}
      onDrop={() => {
        setLifted(null)
        setOver(undefined)
      }}
    />
  )
  /** A column of a lane as a drop target: its looks and its handlers. */
  const target = (lane: ItemGroup, column: Column) => {
    const at = `${lane.key}:${column.name}`
    const own = !!lifted && lifted.item.state.name === column.name
    const elsewhere = !!lifted && lanes.length > 1 && laneOf(lifted.item) !== lane.key
    const closed = !!lifted && !own && (elsewhere || (!!lifted.states && !lifted.states.some((s) => s.name === column.name)))
    const open = lifted && !own && !closed
    return {
      look: cn('rounded-lg bg-muted/50 transition-opacity', closed && 'opacity-40', open && over === at && 'ring-2 ring-ring ring-inset'),
      props: {
        onDragOver: (e: DragEvent) => {
          if (!open) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          if (over !== at) setOver(at)
        },
        onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(undefined),
        onDrop: (e: DragEvent) => {
          if (!open) return
          e.preventDefault()
          setOver(undefined)
          drop(column.name)
        }
      }
    }
  }
  const laneHead = (lane: ItemGroup, folding?: { folded: boolean; fold: () => void }) => (
    <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 py-1 font-medium text-muted-foreground">
      {folding && (
        <Button size="icon-xs" variant="ghost" aria-label={folding.folded ? 'Show lane' : 'Fold lane'} aria-expanded={!folding.folded} onClick={folding.fold}>
          <ChevronRightIcon className={cn('transition-transform', !folding.folded && 'rotate-90')} />
        </Button>
      )}
      {typeof lane.parent === 'number' && <Ancestors id={lane.parent} parentOf={parentOf} onOpen={open} />}
      <GroupLabel group={lane} parentOf={parentOf} onOpen={open} whole />
      <span className="font-normal tabular-nums">{lane.items.length}</span>
    </div>
  )

  if (narrow) {
    const shown = all.find((c) => c.name === picked) ?? all.find((c) => c.items.some((i) => i.id === focus)) ?? all.find((c) => c.items.length) ?? all[0]
    return (
      <>
        <ToggleGroup type="single" size="sm" variant="outline" value={shown?.name} onValueChange={(v) => v && setPicked(v)} className="scrollbar-none w-full shrink-0 overflow-x-auto border-b px-3 py-2">
          {all.map((c) => (
            <ToggleGroupItem key={c.name} value={c.name} className="font-normal">
              <StateMark state={c} />
              {c.name}
              <span className="text-muted-foreground tabular-nums">{c.items.length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5">
          {shown &&
            lanes.map((lane) => {
              const cards = cell(lane, shown)
              if (!cards.length) return null
              return (
                <Fragment key={lane.key}>
                  {lanesBy !== 'none' && laneHead({ ...lane, items: cards })}
                  {cards.map(card)}
                </Fragment>
              )
            })}
          {!shown?.items.length && <span className="py-4 text-sm text-muted-foreground">Nothing here</span>}
        </div>
      </>
    )
  }

  const foldOf = (column: Column) => {
    const id = `${view}:state:${column.name}`
    const folded = folds[id] ?? !column.items.length
    return { folded, fold: () => setFolds({ ...folds, [id]: !folded }) }
  }

  if (lanesBy === 'none')
    return (
      // One scroll for the whole board, both ways; each column as tall as its cards, its name staying on top.
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="flex min-h-full w-max min-w-full gap-2 px-3 py-2.5">
          {all.map((column) => {
            const { folded, fold } = foldOf(column)
            const { look, props } = target(lanes[0], column)
            if (folded)
              return (
                <button
                  key={column.name}
                  aria-label={`Show ${column.name}`}
                  className={cn(look, 'flex w-9 shrink-0 flex-col items-center gap-2.5 py-2.5 text-muted-foreground hover:text-foreground')}
                  onClick={fold}
                  {...props}
                >
                  <span className="tabular-nums">{column.items.length}</span>
                  <StateMark state={column} />
                  <span className="whitespace-nowrap [writing-mode:vertical-rl]">{column.name}</span>
                </button>
              )
            return (
              <section key={column.name} className={cn(look, 'flex w-72 shrink-0 flex-col')} {...props}>
                {/* Opaque while cards pass under it: the page's colour, then the column's. */}
                <div className="sticky top-0 z-1 rounded-t-lg bg-background">
                  <div className="rounded-t-lg bg-muted/50">
                    <ColumnName column={column} onFold={fold} />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 px-1.5 pb-1.5">{column.items.map(card)}</div>
              </section>
            )
          })}
        </div>
      </div>
    )

  return (
    // The columns' names stay on top, each lane's name on the left; a folded column is a narrow strip in every lane.
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex min-h-full w-max min-w-full flex-col px-3 pb-2.5">
        <div className="sticky top-0 z-2 flex gap-2 bg-background pt-2.5 pb-1">
          {all.map((column) => {
            const { folded, fold } = foldOf(column)
            return folded ? (
              <Button key={column.name} size="sm" variant="ghost" aria-label={`Show ${column.name}`} title={column.name} className="w-9 shrink-0 bg-muted/50 px-0 font-normal text-muted-foreground tabular-nums" onClick={fold}>
                {column.items.length}
              </Button>
            ) : (
              <div key={column.name} className="w-72 shrink-0 rounded-lg bg-muted/50">
                <ColumnName column={column} onFold={fold} />
              </div>
            )
          })}
        </div>
        {lanes.map((lane) => {
          const id = `${view}:lane:${lanesBy}:${lane.key}`
          const folded = !!folds[id]
          return (
            <section key={lane.key} className="flex flex-col pb-2">
              <div className="sticky left-3 w-fit max-w-xl lg:max-w-4xl xl:max-w-6xl">{laneHead(lane, { folded, fold: () => setFolds({ ...folds, [id]: !folded }) })}</div>
              {!folded && (
                <div className="flex gap-2">
                  {all.map((column) => {
                    const { look, props } = target(lane, column)
                    const cards = cell(lane, column)
                    return foldOf(column).folded ? (
                      <div key={column.name} className={cn(look, 'flex w-9 shrink-0 justify-center py-2 text-muted-foreground tabular-nums')} {...props}>
                        {cards.length || ''}
                      </div>
                    ) : (
                      <div key={column.name} className={cn(look, 'flex min-h-12 w-72 shrink-0 flex-col gap-1.5 p-1.5')} {...props}>
                        {cards.map(card)}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}

/** A column's state and count, which fold it. */
const ColumnName = ({ column, onFold }: { column: State & { items: WorkItem[] }; onFold: () => void }) => (
  <Button size="sm" variant="ghost" aria-label={`Fold ${column.name}`} className="h-8 w-full justify-start gap-2" onClick={onFold}>
    <StateMark state={column} />
    <span className="truncate">{column.name}</span>
    <span className="font-normal text-muted-foreground tabular-nums">{column.items.length}</span>
  </Button>
)

/**
 * A work item on the board: its type, id and title, and the fields the view shows (Display), each edited where it shows
 * (card-fields.tsx); one its type has but the work item leaves empty shows while the card is hovered.
 */
function ItemCard({ item, hidden, lifted, onOpen, onLift, onDrop }: { item: WorkItem; hidden: View['hidden']; lifted: boolean; onOpen: (how?: How) => void; onLift: () => void; onDrop: () => void }) {
  const { sessions, focus } = useApp()
  const edits = useCardEdits(item)
  const shows = (f: CardField) => !hidden.includes(`card:${f}`)
  const linked = sessions.get(String(item.id))
  const tags = shows('tags') && item.tags.length > 0
  const noTags = shows('tags') && !item.tags.length
  const severity = shows('severity') && (item.severity !== undefined || !!edits?.severity)
  const foot = shows('state') || severity || noTags || (shows('sessions') && !!linked?.length) || shows('changed')
  // A card goes to a column, or to a chat as any work item does.
  const toChat = draggable(workItemItem(item))
  return (
    <ItemContextMenu item={item} onOpen={onOpen}>
      <div
        role="button"
        tabIndex={0}
        data-item={item.id}
        aria-current={focus === item.id || undefined}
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
        onClick={(e) => onOpen(howOf(e))}
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen(howOf(e))}
        className={cn(
          'group/card flex shrink-0 cursor-default flex-col gap-1.5 rounded-lg border bg-card p-2 text-sm outline-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring',
          lifted && 'opacity-45'
        )}
      >
        <div className="flex h-6 items-center gap-1">
          <TypeMark type={item.type} />
          <span className="ml-0.5 min-w-0 flex-1 truncate font-mono text-muted-foreground tabular-nums">{item.id}</span>
          {shows('priority') && (item.priority !== undefined || !!edits?.priority) && <CardPriority item={item} values={edits?.priority ?? []} />}
          {shows('effort') &&
            (edits?.effort ? (
              <CardEffort item={item} field={edits.effort} />
            ) : (
              item.effort !== undefined && (
                <span className="text-muted-foreground tabular-nums" title={`Effort ${item.effort}`}>
                  {item.effort}
                </span>
              )
            ))}
          {shows('assignee') && <CardAssignee item={item} />}
        </div>
        <span className="line-clamp-3 leading-snug">{item.title}</span>
        {tags && <CardTags item={item} />}
        {foot && (
          <div className="flex min-w-0 items-center gap-1.5">
            {shows('state') && <StateButton item={item} small />}
            {severity && <CardSeverity item={item} values={edits?.severity ?? []} />}
            <span className="flex-1" />
            {noTags && <CardTags item={item} empty />}
            {shows('sessions') && <SessionsMark linked={linked} small />}
            {shows('changed') && (
              <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums" title="Last change">
                {format(new Date(item.changed), 'MMM d')}
              </span>
            )}
          </div>
        )}
      </div>
    </ItemContextMenu>
  )
}

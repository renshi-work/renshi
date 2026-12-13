import { useRef, useState, type DragEvent } from 'react'
import { Button, cn, toast, ToggleGroup, ToggleGroupItem } from '@renshi/ui'
import { draggable, useStored } from '@renshi/app'
import { ado } from './data'
import { workItemItem } from './items'
import { COLUMNS } from './listing'
import { useScrollToFocus } from './list'
import { ItemContextMenu } from './menu'
import { attempt, PersonMark, TypeMark } from './parts'
import { SessionsMark } from './sessions'
import { useApp, useOpenItem } from './shared'
import { StateButton, useSetState } from './states'
import type { Category, State, WorkItem } from './types'

/** A card being dragged, and the states its type may take once Azure DevOps has said so. */
interface Lifted {
  item: WorkItem
  states?: State[]
}

/**
 * The same work items as the list, in a column per state category: Proposed, In progress, Resolved (when some state has
 * it), Completed. A card dropped on a column takes its type's first state there. One column at a time when narrow.
 */
export function Board({ view, name, items, narrow }: { view: string; name: string; items: WorkItem[]; narrow: boolean }) {
  const { focus } = useApp()
  const setState = useSetState()
  // Folded or opened by hand; untouched, an empty column is folded.
  const [folds, setFolds] = useStored<Record<string, boolean>>('folds', {})
  const [picked, setPicked] = useState<string>()
  const [lifted, setLifted] = useState<Lifted | null>(null)
  const [over, setOver] = useState<string>()
  const states = useRef<Promise<State[]>>(Promise.resolve([]))
  useScrollToFocus(focus)

  const all = COLUMNS.filter((c) => c.category !== 'Resolved' || items.some((i) => i.state.category === 'Resolved')).map((c) => ({
    ...c,
    items: items.filter((i) => i.state.category === c.category)
  }))
  const open = useOpenItem(
    name,
    all.flatMap((c) => c.items.map((i) => i.id))
  )

  const lift = (item: WorkItem) => {
    states.current = attempt(() => ado.states(item)).then((s) => s.value ?? [])
    // After the browser took its picture of the card.
    setTimeout(() => setLifted({ item }))
    void states.current.then((allowed) => setLifted((l) => l && (l.item.id === item.id ? { item, states: allowed } : l)))
  }
  const drop = (category: Category, column: string) => {
    const item = lifted!.item
    setLifted(null)
    void states.current.then((allowed) => {
      const to = allowed.find((s) => s.category === category)
      if (to) void setState(item, to)
      else toast.error(`A ${item.type.name} has no state in ${column}`)
    })
  }
  const card = (item: WorkItem) => (
    <ItemCard
      key={item.id}
      item={item}
      lifted={lifted?.item.id === item.id}
      onOpen={() => open(item.id)}
      onLift={() => lift(item)}
      onDrop={() => {
        setLifted(null)
        setOver(undefined)
      }}
    />
  )

  if (narrow) {
    const shown = all.find((c) => c.name === picked) ?? all.find((c) => c.items.some((i) => i.id === focus)) ?? all.find((c) => c.items.length) ?? all[0]
    return (
      <>
        <ToggleGroup type="single" size="sm" variant="outline" value={shown?.name} onValueChange={(v) => v && setPicked(v)} className="scrollbar-none w-full shrink-0 overflow-x-auto border-b px-3 py-2">
          {all.map((c) => (
            <ToggleGroupItem key={c.name} value={c.name} className="font-normal">
              {c.name}
              <span className="text-muted-foreground tabular-nums">{c.items.length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5">
          {shown?.items.map(card)}
          {!shown?.items.length && <span className="py-4 text-sm text-muted-foreground">Nothing here</span>}
        </div>
      </>
    )
  }

  return (
    // One scroll for the whole board, both ways; each column as tall as its cards, its name staying on top.
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex min-h-full w-max min-w-full gap-2 px-3 py-2.5">
        {all.map((column) => {
          const id = `${view}:${column.category}`
          const folded = folds[id] ?? !column.items.length
          const own = !!lifted && lifted.item.state.category === column.category
          const closed = !!lifted && !own && !!lifted.states && !lifted.states.some((s) => s.category === column.category)
          const target = lifted && !own && !closed
          const dropProps = {
            onDragOver: (e: DragEvent) => {
              if (!target) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (over !== column.name) setOver(column.name)
            },
            onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(undefined),
            onDrop: (e: DragEvent) => {
              if (!target) return
              e.preventDefault()
              setOver(undefined)
              drop(column.category, column.name)
            }
          }
          const look = cn('rounded-lg bg-muted/50 transition-opacity', closed && 'opacity-40', target && over === column.name && 'ring-2 ring-ring ring-inset')
          const fold = () => setFolds({ ...folds, [id]: !folded })
          if (folded)
            return (
              <button
                key={column.name}
                aria-label={`Show ${column.name}`}
                className={cn(look, 'flex w-9 shrink-0 flex-col items-center gap-2.5 py-2.5 text-xs text-muted-foreground hover:text-foreground')}
                onClick={fold}
                {...dropProps}
              >
                <span className="tabular-nums">{column.items.length}</span>
                <span className="whitespace-nowrap [writing-mode:vertical-rl]">{column.name}</span>
              </button>
            )
          return (
            <section key={column.name} className={cn(look, 'flex w-72 shrink-0 flex-col')} {...dropProps}>
              {/* Opaque while cards pass under it: the page's colour, then the column's. */}
              <div className="sticky top-0 z-1 rounded-t-lg bg-background">
                <div className="rounded-t-lg bg-muted/50">
                  <Button size="sm" variant="ghost" aria-label={`Fold ${column.name}`} className="h-8 w-full justify-start gap-2" onClick={fold}>
                    <span className="truncate">{column.name}</span>
                    <span className="font-normal text-muted-foreground tabular-nums">{column.items.length}</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5 px-1.5 pb-1.5">{column.items.map(card)}</div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function ItemCard({ item, lifted, onOpen, onLift, onDrop }: { item: WorkItem; lifted: boolean; onOpen: () => void; onLift: () => void; onDrop: () => void }) {
  const { sessions, focus } = useApp()
  // A card goes to a column, or to a chat as any work item does.
  const toChat = draggable(workItemItem(item))
  return (
    <ItemContextMenu item={item}>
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
        onClick={onOpen}
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen()}
        className={cn(
          'flex shrink-0 cursor-default flex-col gap-1.5 rounded-lg border bg-card p-2 text-sm outline-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring',
          lifted && 'opacity-45'
        )}
      >
        <div className="flex items-center gap-1.5">
          <TypeMark type={item.type} />
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground tabular-nums">{item.id}</span>
          {item.effort !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{item.effort}</span>}
          <PersonMark person={item.assignee} />
        </div>
        <span className="line-clamp-3 leading-snug">{item.title}</span>
        <div className="flex items-center justify-between gap-1">
          <StateButton item={item} small />
          <SessionsMark linked={sessions.get(String(item.id))} small />
        </div>
      </div>
    </ItemContextMenu>
  )
}

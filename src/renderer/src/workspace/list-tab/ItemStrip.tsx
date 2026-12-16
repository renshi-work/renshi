import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { FolderIcon } from 'lucide-react'
import type { ItemDrag } from './TreeRow'
import type { TreeItem } from './item-tree'
import { cn } from '@/lib/utils'

/**
 * A list tab's first row in strip mode (Artifacts, Uploads): one pill per item, scrolling sideways
 * with the open one kept in view (its actions are in the header under the strips, as in the tree).
 * A pill renames on double-click or F2 (where `onRename` is given) and drags to the composer. One
 * tab stop: ← → / Home / End move, ↵ / Space open, ↓ goes to the folder's files. `trailing` ends the row, outside the
 * scroller (the list's layout menu).
 */
export function ItemStrip({
  label,
  items,
  selected,
  marks,
  drag,
  onSelect,
  onRename,
  onDown,
  trailing,
  last = false
}: {
  /** The strip's accessible name ("Artifacts", "Uploads"). */
  label: string
  /** In list order. */
  items: TreeItem[]
  /** The item on screen. */
  selected: string
  /** A pill's trailing marks (ItemMarks). */
  marks?: (id: string) => ReactNode
  /** What a pill drags to the composer; null when it does not drag. */
  drag?: (id: string) => ItemDrag | null
  onSelect: (id: string) => void
  onRename?: (id: string) => void
  /** ↓: to the row under this one. */
  onDown: () => void
  trailing?: ReactNode
  /** No row of files under this one: it draws the line. */
  last?: boolean
}) {
  const pills = useRef(new Map<string, HTMLButtonElement>())
  const [focusId, setFocusId] = useState<string | null>(null)
  const tabStop = focusId && items.some((a) => a.id === focusId) ? focusId : selected

  // The open item stays in view, whatever opened it (a pill, a chat attachment, the palette).
  useEffect(() => {
    pills.current.get(selected)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected])

  const focus = (a: TreeItem | undefined) => {
    if (!a) return
    setFocusId(a.id)
    pills.current.get(a.id)?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = items.findIndex((a) => a.id === (e.target as HTMLElement).dataset.id)
    if (index < 0) return
    let handled = true
    if (e.key === 'ArrowRight') focus(items[index + 1])
    else if (e.key === 'ArrowLeft') focus(items[index - 1])
    else if (e.key === 'Home') focus(items[0])
    else if (e.key === 'End') focus(items.at(-1))
    else if (e.key === 'ArrowDown') onDown()
    else if (e.key === 'F2' && onRename) onRename(items[index].id)
    else handled = false
    if (handled) e.preventDefault()
  }

  return (
    <div data-item-strip className={cn('flex h-10 shrink-0 items-center gap-2 px-2', last && 'border-b')}>
      <div role="tablist" aria-label={label} className="scrollbar-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" onKeyDown={onKeyDown}>
        {items.map((a) => (
          <ItemPill
            key={a.id}
            item={a}
            active={a.id === selected}
            tabStop={a.id === tabStop}
            marks={marks?.(a.id)}
            drag={drag?.(a.id) ?? null}
            register={(el) => {
              if (el) pills.current.set(a.id, el)
              else pills.current.delete(a.id)
            }}
            onClick={() => {
              setFocusId(a.id)
              onSelect(a.id)
            }}
            onRename={onRename && (() => onRename(a.id))}
          />
        ))}
      </div>
      {trailing}
    </div>
  )
}

function ItemPill({
  item,
  active,
  tabStop,
  marks,
  drag,
  register,
  onClick,
  onRename
}: {
  item: TreeItem
  active: boolean
  tabStop: boolean
  marks: ReactNode
  drag: ItemDrag | null
  register: (el: HTMLButtonElement | null) => void
  onClick: () => void
  onRename?: () => void
}) {
  const [dragging, setDragging] = useState(false)
  return (
    <button
      ref={register}
      type="button"
      role="tab"
      data-id={item.id}
      aria-selected={active}
      tabIndex={tabStop ? 0 : -1}
      draggable={!!drag}
      onDragStart={
        drag
          ? (e) => {
              e.dataTransfer.setData(drag.type, drag.data)
              e.dataTransfer.effectAllowed = 'copy'
              setDragging(true)
            }
          : undefined
      }
      onDragEnd={() => setDragging(false)}
      onClick={onClick}
      onDoubleClick={onRename}
      className={cn(
        'flex h-7 max-w-56 shrink-0 cursor-default items-center gap-1.5 rounded-md px-2 text-xs outline-none select-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50',
        active ? 'bg-muted font-medium hover:bg-muted' : 'text-muted-foreground hover:text-foreground',
        dragging && 'opacity-50'
      )}
    >
      {item.folder ? <FolderIcon className="size-3.5 shrink-0" /> : item.icon('size-3.5 shrink-0')}
      <span className="min-w-0 truncate">{item.title}</span>
      {marks}
    </button>
  )
}

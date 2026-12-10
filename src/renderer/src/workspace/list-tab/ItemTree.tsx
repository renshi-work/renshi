import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { ReactNode } from 'react'
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import type { FolderListing } from './use-folder-listings'
import { baseName, buildTree, type TreeItem, type TreeNode } from './item-tree'
import { cn } from '@/lib/utils'

/** How long typed letters keep adding up to one name (type-ahead). */
const TYPEAHEAD_MS = 600

interface Row {
  key: string
  /** 1 for the items, then one more per folder. */
  level: number
  /** `note`: a quiet line (loading, empty, error) the keyboard skips. */
  kind: 'item' | 'dir' | 'file' | 'note'
  item: TreeItem
  /** Inside the folder item; "" for the item itself. */
  path: string
  name: string
  /** Set on rows that fold. */
  expanded?: boolean
  /** The row this one sits in. */
  parent: string | null
  /** A note telling why the folder's files are missing. */
  failed?: boolean
}

/** What a row drags to the composer. */
export interface ItemDrag {
  type: string
  data: string
}

const itemKey = (id: string) => `a:${id}`
const entryKey = (id: string, path: string) => `f:${id}/${path}`

/**
 * A list tab's list in tree mode (ListDetail's rail; Artifacts, Uploads): one explorer-style tree
 * where the items are the first level and a folder item unfolds its files in place, every row the
 * same height at every depth. A folder (the item or one inside it) opens like a file, showing what
 * it holds and attaching on its own; clicking it again, or its chevron, folds it. The selected folder
 * unfolds; inner folders start open. One tab stop (roving tabindex): arrows move and fold, Home /
 * End, type-ahead, ↵ / Space open, F2 renames (where `onRename` is given).
 */
export function ItemTree({
  label,
  items,
  selected,
  openOf,
  listingOf,
  marks,
  drag,
  onSelect,
  onOpen,
  onRename
}: {
  /** The tree's accessible name ("Artifacts", "Uploads"). */
  label: string
  /** In list order. */
  items: TreeItem[]
  /** The item on screen. */
  selected: string
  /** What a folder item shows: a file or folder inside it, "" for the folder itself, null while unknown. */
  openOf: (id: string) => string | null
  listingOf: (id: string) => FolderListing
  /** The trailing marks (ItemMarks) of an item (`path` "") or of a file or folder inside it. */
  marks?: (id: string, path: string) => ReactNode
  /** What a row drags to the composer (an item: `path` ""); null when it does not drag. */
  drag?: (id: string, path: string) => ItemDrag | null
  /** Opens an item that is not a folder. */
  onSelect: (id: string) => void
  /** Opens a folder item (`path` "") or a file or folder inside it. */
  onOpen: (id: string, path: string) => void
  onRename?: (id: string) => void
}) {
  const selectedItem = items.find((a) => a.id === selected)
  // The folder items unfolded; the selected one unfolds whenever it becomes selected.
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set(selectedItem?.folder ? [selected] : []))
  const [unfoldedFor, setUnfoldedFor] = useState(selected)
  if (unfoldedFor !== selected) {
    setUnfoldedFor(selected)
    if (selectedItem?.folder && !unfolded.has(selected)) setUnfolded(new Set(unfolded).add(selected))
  }
  // Inner folders the user folded (entry keys).
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const elements = useRef(new Map<string, HTMLDivElement>())
  const typed = useRef({ text: '', at: 0 })

  const rows: Row[] = []
  for (const a of items) {
    const key = itemKey(a.id)
    const open = a.folder && unfolded.has(a.id)
    rows.push({ key, level: 1, kind: 'item', item: a, path: '', name: a.title, expanded: a.folder ? open : undefined, parent: null })
    if (!open) continue
    const { entries, error } = listingOf(a.id)
    const note = (name: string, failed = false) => rows.push({ key: `${key}:note`, level: 2, kind: 'note', item: a, path: '', name, parent: key, failed })
    if (error) note(error, true)
    else if (!entries) note('')
    else if (!entries.length) note('Empty folder')
    const walk = (nodes: TreeNode[], level: number, parent: string) => {
      for (const { entry, children } of nodes) {
        const k = entryKey(a.id, entry.path)
        const isDir = entry.type === 'dir'
        const expanded = isDir && !closed.has(k)
        rows.push({
          key: k,
          level,
          kind: isDir ? 'dir' : 'file',
          item: a,
          path: entry.path,
          name: baseName(entry.path),
          expanded: isDir ? expanded : undefined,
          parent
        })
        if (expanded) walk(children, level + 1, k)
      }
    }
    if (entries) walk(buildTree(entries), 2, key)
  }

  // The row on screen: what the selected folder shows when its row is there, else the item.
  const openPath = selectedItem?.folder ? openOf(selectedItem.id) : null
  const openRow = openPath ? entryKey(selected, openPath) : null
  const activeKey = openRow && rows.some((r) => r.key === openRow) ? openRow : itemKey(selected)
  const navigable = rows.filter((r) => r.kind !== 'note')
  const tabStop = focusKey && navigable.some((r) => r.key === focusKey) ? focusKey : activeKey

  // The row on screen stays in view, whatever opened it (a row, a chat attachment, the palette).
  useEffect(() => {
    elements.current.get(activeKey)?.scrollIntoView({ block: 'nearest' })
  }, [activeKey])

  const setExpanded = (row: Row, open: boolean) => {
    if (row.kind === 'item') {
      const next = new Set(unfolded)
      if (open) next.add(row.item.id)
      else next.delete(row.item.id)
      setUnfolded(next)
    } else {
      const next = new Set(closed)
      if (open) next.delete(row.key)
      else next.add(row.key)
      setClosed(next)
    }
  }

  const activate = (row: Row) => {
    if (row.kind === 'note') return
    if (row.kind === 'item' && !row.item.folder) return onSelect(row.item.id)
    if (row.kind === 'file') return onOpen(row.item.id, row.path)
    // A folder on screen folds and unfolds; any other opens, unfolding.
    if (row.key === activeKey) return setExpanded(row, !row.expanded)
    onOpen(row.item.id, row.path)
    if (!row.expanded) setExpanded(row, true)
  }

  const register = (key: string, el: HTMLDivElement | null) => {
    if (el) elements.current.set(key, el)
    else elements.current.delete(key)
  }

  const focus = (row: Row | undefined) => {
    if (!row) return
    setFocusKey(row.key)
    elements.current.get(row.key)?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = navigable.findIndex((r) => r.key === (e.target as HTMLElement).dataset.key)
    const row = navigable[index]
    if (!row) return
    let handled = true
    switch (e.key) {
      case 'ArrowDown':
        focus(navigable[index + 1])
        break
      case 'ArrowUp':
        focus(navigable[index - 1])
        break
      case 'Home':
        focus(navigable[0])
        break
      case 'End':
        focus(navigable.at(-1))
        break
      case 'ArrowRight':
        if (row.expanded === false) setExpanded(row, true)
        else if (row.expanded && navigable[index + 1]?.parent === row.key) focus(navigable[index + 1])
        break
      case 'ArrowLeft':
        if (row.expanded) setExpanded(row, false)
        else focus(navigable.find((r) => r.key === row.parent))
        break
      case 'Enter':
      case ' ':
        activate(row)
        break
      case 'F2':
        if (row.kind === 'item' && onRename) onRename(row.item.id)
        else handled = false
        break
      default:
        handled = false
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          // Type-ahead: the next row whose name starts with what was typed.
          const now = e.timeStamp
          const text = (now - typed.current.at < TYPEAHEAD_MS ? typed.current.text : '') + e.key.toLowerCase()
          typed.current = { text, at: now }
          const from = text.length === 1 ? index + 1 : index
          const order = [...navigable.slice(from), ...navigable.slice(0, from)]
          focus(order.find((r) => r.name.toLowerCase().startsWith(text)))
          handled = true
        }
    }
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  return (
    <ScrollArea className="min-h-0 flex-1">
      {/* ScrollArea lays its content out as a table; with no intrinsic width the tree takes the rail's, so names truncate. */}
      <div role="tree" aria-label={label} className="flex flex-col py-1 contain-inline-size" onKeyDown={onKeyDown}>
        {rows.map((row) => (
          <TreeRow
            key={row.key}
            row={row}
            active={row.key === activeKey}
            tabStop={row.key === tabStop}
            marks={row.kind === 'note' ? null : marks?.(row.item.id, row.path)}
            drag={row.kind === 'note' ? null : (drag?.(row.item.id, row.path) ?? null)}
            register={register}
            onClick={() => {
              setFocusKey(row.key)
              activate(row)
            }}
            onToggle={() => {
              setFocusKey(row.key)
              setExpanded(row, !row.expanded)
            }}
            onFocus={() => setFocusKey(row.key)}
          />
        ))}
      </div>
    </ScrollArea>
  )
}

function TreeRow({
  row,
  active,
  tabStop,
  marks,
  drag,
  register,
  onClick,
  onToggle,
  onFocus
}: {
  row: Row
  active: boolean
  tabStop: boolean
  marks: ReactNode
  drag: ItemDrag | null
  register: (key: string, el: HTMLDivElement | null) => void
  onClick: () => void
  /** The chevron: folds or unfolds without opening. */
  onToggle: () => void
  onFocus: () => void
}) {
  const [dragging, setDragging] = useState(false)
  const indent = { paddingLeft: 8 + (row.level - 1) * 12 }
  if (row.kind === 'note') {
    return (
      <div role="treeitem" aria-level={row.level} aria-disabled className="flex h-7 shrink-0 items-center gap-1.5 pr-2 text-xs text-muted-foreground" style={indent}>
        <span className="size-3 shrink-0" />
        {row.name ? <span className={cn('min-w-0 truncate', row.failed && 'text-destructive')}>{row.name}</span> : <Spinner className="size-3" />}
      </div>
    )
  }
  const { item } = row
  const FolderMark = row.expanded ? FolderOpenIcon : FolderIcon
  const iconClass = 'size-3.5 shrink-0 text-muted-foreground'
  const icon =
    row.kind === 'file' ? (
      <FileTypeIcon file={row.path} className={iconClass} />
    ) : row.kind === 'dir' || item.folder ? (
      <FolderMark className={iconClass} />
    ) : (
      item.icon(iconClass)
    )

  return (
    <div
      ref={(el) => register(row.key, el)}
      role="treeitem"
      data-key={row.key}
      aria-level={row.level}
      aria-expanded={row.expanded}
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
      onFocus={onFocus}
      className={cn(
        'flex h-7 shrink-0 cursor-default items-center gap-1.5 pr-2 text-xs outline-none select-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        active && 'bg-muted hover:bg-muted',
        dragging && 'opacity-50'
      )}
      // Indentation depends on depth, which classes cannot express.
      style={indent}
    >
      {row.expanded === undefined ? (
        <span className="size-3 shrink-0" />
      ) : (
        // Folds without opening (pointer only: the keyboard folds with ← →).
        <ChevronRightIcon
          aria-hidden
          onClick={(e) => {
            e.stopPropagation()
            onToggle()
          }}
          className={cn('size-3 shrink-0 text-muted-foreground transition-transform', row.expanded && 'rotate-90')}
        />
      )}
      {icon}
      <span className="min-w-0 flex-1 truncate">{row.name}</span>
      {marks}
    </div>
  )
}

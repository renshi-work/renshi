import { useState, type ComponentProps, type ReactNode } from 'react'
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** What a row drags to the composer. */
export interface ItemDrag {
  type: string
  data: string
}

/** A level's indentation: classes cannot express it. */
export const treeIndent = (level: number) => ({ paddingLeft: 8 + (level - 1) * 14 })

/** A tree's folder icon, open or closed. */
export function TreeFolderIcon({ open, className }: { open?: boolean; className?: string }) {
  const Icon = open ? FolderOpenIcon : FolderIcon
  return <Icon className={className} />
}

/** The class of a row's icon. */
export const TREE_ICON = 'size-3.5 shrink-0 text-muted-foreground'

/**
 * One row of a list tab's tree (ItemTree, Files' FileTree), the same height at every depth: the chevron of a row that
 * folds, its icon, its name, then what marks it (`marks`). It drags to the composer. Its keys are the tree's
 * (`useTreeKeys`). Other props go to the row's element, so a tooltip can wrap it.
 */
export function TreeRow({
  rowKey,
  level,
  expanded,
  active,
  tabStop,
  icon,
  name,
  marks,
  drag,
  quiet,
  struck,
  outlined,
  onToggle,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'name'> & {
  rowKey: string
  /** 1 at the top. */
  level: number
  /** Set on rows that fold. */
  expanded?: boolean
  /** The row on screen. */
  active: boolean
  tabStop: boolean
  icon: ReactNode
  name: ReactNode
  marks?: ReactNode
  drag: ItemDrag | null
  /** A muted name (a file git ignores). */
  quiet?: boolean
  /** Its file is gone. */
  struck?: boolean
  /** Its context menu is open. */
  outlined?: boolean
  /** The chevron: folds or unfolds without opening. */
  onToggle?: () => void
}) {
  const [dragging, setDragging] = useState(false)
  return (
    <div
      role="treeitem"
      data-key={rowKey}
      aria-level={level}
      aria-expanded={expanded}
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
      {...props}
      className={cn(
        'flex h-7 shrink-0 cursor-default items-center gap-1.5 pr-2.5 text-2sm outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        active ? 'bg-muted' : 'hover:bg-foreground/4',
        outlined && 'ring-1 ring-ring ring-inset',
        dragging && 'opacity-50',
        className
      )}
      style={treeIndent(level)}
    >
      {expanded === undefined ? (
        <span className="size-3 shrink-0" />
      ) : (
        // Folds without opening (pointer only: the keyboard folds with ← →).
        <ChevronRightIcon
          aria-hidden
          onClick={(e) => {
            e.stopPropagation()
            onToggle?.()
          }}
          className={cn('size-3 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')}
        />
      )}
      {icon}
      <span className={cn('min-w-0 flex-1 truncate', (quiet || struck) && 'text-muted-foreground', struck && 'line-through')}>{name}</span>
      {marks}
    </div>
  )
}

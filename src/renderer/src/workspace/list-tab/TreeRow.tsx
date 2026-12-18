import { useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { isCut, MiddleText } from '@/components/MiddleText'
import { cn } from '@/lib/utils'

/** What a row drags to the composer. */
export interface ItemDrag {
  type: string
  data: string
}

/** A level's indentation: classes cannot express it. */
export const treeIndent = (level: number) => 8 + (level - 1) * 14

/** A tree's folder icon, open or closed. */
export function TreeFolderIcon({ open, className }: { open?: boolean; className?: string }) {
  const Icon = open ? FolderOpenIcon : FolderIcon
  return <Icon className={className} />
}

/** The class of a row's icon. */
export const TREE_ICON = 'size-3.5 shrink-0 text-muted-foreground'

/**
 * One row of a list tab's tree (ItemTree, Files' FileTree), the same height at every depth: the chevron of a row that
 * folds, its icon, its name (cut in its middle: `RowTooltip` has it whole), then what marks it (`marks`). It drags to the composer. Its keys are the tree's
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
  editing,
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
  /** Its name is a `NameField`: the row grows for the field's message, and loses its marks. */
  editing?: boolean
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
        'flex shrink-0 cursor-default gap-1.5 pr-2.5 text-2sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        editing ? 'min-h-7 items-start py-1' : 'h-7 items-center select-none',
        active ? 'bg-muted' : 'hover:bg-foreground/4',
        outlined && 'ring-1 ring-ring ring-inset',
        dragging && 'opacity-50',
        className
      )}
      style={{ paddingLeft: treeIndent(level) }}
    >
      <span className={cn('flex shrink-0 items-center gap-1.5', editing && 'h-5')}>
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
      </span>
      {editing ? (
        name
      ) : typeof name === 'string' ? (
        <MiddleText text={name} className={cn('flex-1', (quiet || struck) && 'text-muted-foreground', struck && 'line-through')} />
      ) : (
        <span data-middle-head="" className="min-w-0 flex-1 truncate">
          {name}
        </span>
      )}
      {!editing && marks}
    </div>
  )
}

/** The tooltip of a row (`children`, a TreeRow): its path while its name is cut, then `facts`, all that applies to it. None when there is neither. */
export function RowTooltip({ path, facts, children }: { path: string; facts?: string; children: ReactElement }) {
  /** The row's element: a ref of its own would take the row's. */
  const row = useRef<Element>(null)
  const [open, setOpen] = useState<{ cut: boolean } | null>(null)
  return (
    <Tooltip
      open={!!open}
      onOpenChange={(next) => {
        const cut = next && isCut(row.current)
        setOpen(cut || (next && facts) ? { cut } : null)
      }}
    >
      <TooltipTrigger asChild onPointerEnter={(e) => void (row.current = e.currentTarget)} onFocus={(e) => void (row.current = e.currentTarget)}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-96 flex-col items-start gap-0.5 break-all">
        {open?.cut && <span>{path}</span>}
        {facts && <span className={cn(open?.cut && 'text-muted-foreground')}>{facts}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

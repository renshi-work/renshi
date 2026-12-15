import type { ComponentProps, ReactNode } from 'react'
import { XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { cn } from '@/lib/utils'

/**
 * The form's tiles: what is in the report first (solid cards: a picture or an icon with its name, × to take it out),
 * then what can be added (dashed, an icon and a verb). A tile's look is its state: no checkbox, no "Not included".
 */
export const TILE_GRID = 'grid grid-cols-4 gap-2'

const TILE = 'relative h-20 min-w-0 rounded-lg'

/** Something in the report: a press opens it (`onOpen`), its × (on hover or focus) takes it out. */
export function AttachedTile({
  label,
  removeLabel,
  onOpen,
  onRemove,
  actions,
  children
}: {
  /** Its name for a screen reader, with what a press does ("See screenshot 1"). */
  label: string
  removeLabel: string
  onOpen?: () => void
  onRemove: () => void
  /** More buttons beside the × (a screenshot's pencil). */
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <div className={cn(TILE, 'group/tile overflow-hidden border bg-card shadow-xs')}>
      <OpenButton label={label} onClick={onOpen}>
        {children}
      </OpenButton>
      <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100">
        {actions}
        <Button variant="secondary" size="icon-xs" className="rounded-full" aria-label={removeLabel} onClick={onRemove}>
          <XIcon />
        </Button>
      </div>
    </div>
  )
}

/** The whole tile as one button. */
function OpenButton({ label, className, children, ...props }: ComponentProps<'button'> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn('size-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', className)}
      {...props}
    >
      {children}
    </button>
  )
}

/** A tile's body without a picture: its icon, its name, one muted line. */
export function TileText({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <span className="flex size-full flex-col justify-between p-2.5">
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs font-medium">{title}</span>
        <span className="truncate text-2xs text-muted-foreground tabular-nums">{detail}</span>
      </span>
    </span>
  )
}

/** Something that can be added: dashed, after the tiles in the report. */
export function AddTile({ icon, label, className, ...props }: ComponentProps<'button'> & { icon: ReactNode; label: string }) {
  return (
    <button
      type="button"
      className={cn(
        TILE,
        'flex flex-col items-center justify-center gap-1.5 border border-dashed px-2 text-xs text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4',
        className
      )}
      {...props}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  )
}

/** Text as it is sent: monospace, wrapped (its card or section scrolls). */
export function SentText({ text }: { text: string }) {
  return <pre className="font-mono text-xs whitespace-pre-wrap text-muted-foreground">{text}</pre>
}

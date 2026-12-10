import { useEffect, useRef, useState } from 'react'
import { ListFilterIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import type { NotificationView } from '../shared'
import { Button } from '@renshi/design/components/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { Input } from '@renshi/design/components/input'
import { saveSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'

/**
 * The row at the top of the list: the predefined filters, then the saved views, each with its unread ones. A saved
 * view's options are under a right-click; double-click or F2 renames it in place.
 */
export function NotificationViewTabs({
  predefined,
  saved,
  active,
  count,
  onPick,
  onEditFilters,
  onDeleted
}: {
  predefined: NotificationView[]
  saved: NotificationView[]
  active: string
  count: (view: NotificationView) => number
  onPick: (view: NotificationView) => void
  onEditFilters: (view: NotificationView) => void
  onDeleted: (view: NotificationView) => void
}) {
  const [renaming, setRenaming] = useState<string | null>(null)
  /** What a menu item opens takes the focus once the menu let go of it. */
  const afterMenu = useRef<(() => void) | null>(null)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    row.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, saved.length])

  const tab = (view: NotificationView, own = false) => {
    const unread = count(view)
    return (
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={active === view.id}
        className={cn('font-normal text-muted-foreground', active === view.id && 'bg-accent font-medium text-accent-foreground')}
        onClick={() => onPick(view)}
        {...(own && {
          onDoubleClick: () => setRenaming(view.id),
          onKeyDown: (e) => {
            if (e.key === 'F2') setRenaming(view.id)
          }
        })}
      >
        {view.name}
        {unread > 0 && <span className="text-xs text-muted-foreground tabular-nums">{unread}</span>}
      </Button>
    )
  }

  return (
    <div ref={row} className="scrollbar-none flex shrink-0 items-center gap-0.5 overflow-x-auto border-b px-2 py-1.5">
      {predefined.map((view) => (
        <span key={view.id} className="contents">
          {tab(view)}
        </span>
      ))}
      {saved.map((view) =>
        renaming === view.id ? (
          <Input
            key={view.id}
            autoFocus
            aria-label="View name"
            defaultValue={view.name}
            className="h-7 w-32 shrink-0 px-2 text-sm"
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => {
              const name = e.currentTarget.value.trim()
              setRenaming(null)
              if (name && name !== view.name) saveSettings({ type: 'notification.view.save', view: { ...view, name } })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.value = view.name
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
            }}
          />
        ) : (
          <ContextMenu key={view.id}>
            <ContextMenuTrigger asChild>{tab(view, true)}</ContextMenuTrigger>
            <ContextMenuContent
              className="w-44"
              onCloseAutoFocus={(e) => {
                if (!afterMenu.current) return
                e.preventDefault()
                afterMenu.current()
                afterMenu.current = null
              }}
            >
              <ContextMenuItem onSelect={() => (afterMenu.current = () => setRenaming(view.id))}>
                <PencilIcon />
                Rename
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => (afterMenu.current = () => onEditFilters(view))}>
                <ListFilterIcon />
                Edit filters
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                onSelect={() => {
                  onDeleted(view)
                  saveSettings({ type: 'notification.view.remove', id: view.id })
                }}
              >
                <Trash2Icon />
                Delete view
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        )
      )}
    </div>
  )
}

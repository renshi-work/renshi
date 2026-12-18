import { useRef, useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { DropdownMenuItem } from '@renshi/design/components/dropdown-menu'
import { SiteViewMenuItems, SiteViewNameField } from '../../../features/browsers/renderer'
import type { SiteView } from '../../../features/browsers/shared'
import { LaunchItemIcon, type WorkspaceLaunchItem } from '@/workspace/launch-item'

/**
 * A site view's row in the workspace's + menu: a click opens a new browser on it; its right-click menu (and F2) renames
 * it in place, copies its address or removes it. While the name is edited the row neither opens nor gives the focus
 * away to the pointer.
 */
export function SiteViewMenuItem({
  item,
  onLaunch,
  onRename,
  onRemove
}: {
  item: Extract<WorkspaceLaunchItem, { kind: 'site-view' }>
  onLaunch: (item: WorkspaceLaunchItem) => void
  onRename: (view: SiteView, name: string) => void
  onRemove: (view: SiteView) => void
}) {
  const { view } = item
  const row = useRef<HTMLDivElement>(null)
  const [renaming, setRenaming] = useState(false)
  // Rename from the right-click menu: its closing must not take the focus back from the field.
  const renameNext = useRef(false)
  const keep = (e: { preventDefault: () => void }) => renaming && e.preventDefault()
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={renaming}>
        <DropdownMenuItem
          ref={row}
          onSelect={(e) => (renaming ? e.preventDefault() : onLaunch(item))}
          onPointerMove={keep}
          onPointerLeave={keep}
          onKeyDown={(e) => {
            if (e.key !== 'F2' || renaming) return
            e.preventDefault()
            setRenaming(true)
          }}
        >
          <LaunchItemIcon item={item} />
          {renaming ? (
            <SiteViewNameField
              name={view.name}
              onDone={(name) => {
                setRenaming(false)
                if (name) onRename(view, name)
                setTimeout(() => row.current?.focus())
              }}
            />
          ) : (
            <span className="truncate">{view.name}</span>
          )}
        </DropdownMenuItem>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-48"
        onCloseAutoFocus={(e) => {
          if (!renameNext.current) return
          renameNext.current = false
          e.preventDefault()
        }}
      >
        <SiteViewMenuItems
          view={view}
          onRename={() => {
            renameNext.current = true
            setRenaming(true)
          }}
          onRemove={() => onRemove(view)}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

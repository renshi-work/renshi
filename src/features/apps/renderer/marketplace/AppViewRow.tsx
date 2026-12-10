import { createElement, useRef } from 'react'
import { MoreHorizontalIcon, PencilLineIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import type { AppInstallation, AppView } from '../../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from '@renshi/design/components/item'
import { AppLogo } from '../AppLogo'
import { ViewNameInput } from '../views/ViewNameInput'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings } from '@/hooks/use-settings'
import { placeIcon, placeLabel, startRenaming, useRenaming } from '../views/app-views'

/**
 * One view on an installation's Settings page: the app's logo and the view's name, then where it
 * shows (a badge) and ⋯ (Open, Rename, Remove from ‹place›). A click on the row opens it; Rename
 * types the name in the row (↵ or leaving keeps it, Esc drops it).
 */
export function AppViewRow({ installation, view, icon, onOpen }: { installation: AppInstallation; view: AppView; icon?: string; onOpen: () => void }) {
  const projects = useProjects()
  const renaming = useRenaming() === view.id
  // Rename from the menu: the menu must not take the focus back from the name field as it closes.
  const keepFocus = useRef(false)
  const place = placeLabel(view, projects)

  return (
    <Item size="sm" className="relative rounded-none hover:bg-muted/50 has-focus-visible:bg-muted/50">
      <ItemMedia>
        <AppLogo icon={icon} name={installation.name} />
      </ItemMedia>
      {/* Esc in the name field gives up the name, it does not leave Settings. */}
      <ItemContent className="min-w-0" onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()}>
        {renaming ? (
          <ViewNameInput installation={installation.id} view={view} className="h-7 w-full max-w-64" />
        ) : (
          <ItemTitle>
            <button type="button" className="truncate text-left outline-none after:absolute after:inset-0" onClick={onOpen}>
              {view.name}
            </button>
          </ItemTitle>
        )}
      </ItemContent>
      <ItemActions>
        <Badge variant="outline">
          {createElement(placeIcon(view))}
          {place}
        </Badge>
        {!renaming && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label={`More for ${view.name}`} className="relative">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-56"
              onCloseAutoFocus={(e) => {
                if (!keepFocus.current) return
                keepFocus.current = false
                e.preventDefault()
              }}
            >
              <DropdownMenuItem onSelect={onOpen}>
                <PlayIcon />
                Open
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  keepFocus.current = true
                  startRenaming(view.id)
                }}
              >
                <PencilLineIcon />
                Rename
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() =>
                  saveSettings({
                    type: 'app.view.remove',
                    installation: installation.id,
                    view: view.id
                  })
                }
              >
                <Trash2Icon />
                Remove from {place}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </ItemActions>
    </Item>
  )
}

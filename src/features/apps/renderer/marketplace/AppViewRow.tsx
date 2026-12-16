import { createElement, useRef } from 'react'
import { ChevronDownIcon, MoreHorizontalIcon, PencilLineIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import { viewProjects, type AppInstallation, type AppManifest, type AppView } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from '@renshi/design/components/item'
import { AppLogo } from '../AppLogo'
import { ViewNameInput } from '../views/ViewNameInput'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'
import { PLACE_NAMES, placeIcon, placeLabel, startRenaming, useRenaming } from '../views/app-views'
import { ProjectsMenu } from '../views/PlaceField'

/**
 * One view on an installation's Settings page: the app's logo and the view's name, then where it
 * shows (in sessions, a menu of their projects, kept at once) and ⋯ (Open, Rename, Remove from ‹place›). A click on the
 * row opens it (`onOpen`: not a view in sessions only, which has nowhere to open); Rename types the name in the row (↵ or
 * leaving keeps it, Esc drops it).
 */
export function AppViewRow({ installation, manifest, view, icon, onOpen }: { installation: AppInstallation; manifest?: AppManifest; view: AppView; icon?: string; onOpen?: () => void }) {
  const projects = useProjects()
  const renaming = useRenaming() === view.id
  // Rename from the menu: the menu must not take the focus back from the name field as it closes.
  const keepFocus = useRef(false)
  const place = placeLabel(view, projects)

  return (
    <Item size="sm" className={cn('relative rounded-none', onOpen && 'hover:bg-muted/50 has-focus-visible:bg-muted/50')}>
      <ItemMedia>
        <AppLogo icon={icon} name={installation.name} />
      </ItemMedia>
      {/* Esc in the name field gives up the name, it does not leave Settings. */}
      <ItemContent className="min-w-0" onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()}>
        {renaming ? (
          <ViewNameInput installation={installation.id} view={view} className="h-7 w-full max-w-64" />
        ) : (
          <ItemTitle>
            {onOpen ? (
              <button type="button" className="truncate text-left outline-none after:absolute after:inset-0" onClick={onOpen}>
                {view.name}
              </button>
            ) : (
              <span className="truncate">{view.name}</span>
            )}
          </ItemTitle>
        )}
      </ItemContent>
      <ItemActions>
        {view.place === 'sessions' ? (
          <ProjectsMenu
            manifest={manifest}
            projects={viewProjects(view)}
            align="end"
            onChange={(projects) => saveSettings({ type: 'app.view.save', installation: installation.id, view: { ...view, project: undefined, projects } })}
          >
            <Button variant="ghost" size="sm" className="relative max-w-72 font-normal text-muted-foreground">
              {createElement(placeIcon(view))}
              <span className="min-w-0 truncate">{place}</span>
              <ChevronDownIcon />
            </Button>
          </ProjectsMenu>
        ) : (
          <span className="flex items-center gap-1.5 px-2.5 text-sm text-muted-foreground [&_svg]:size-4">
            {createElement(placeIcon(view))}
            {place}
          </span>
        )}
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
              {onOpen && (
                <DropdownMenuItem onSelect={onOpen}>
                  <PlayIcon />
                  Open
                </DropdownMenuItem>
              )}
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
                Remove from {PLACE_NAMES[view.place]}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </ItemActions>
    </Item>
  )
}

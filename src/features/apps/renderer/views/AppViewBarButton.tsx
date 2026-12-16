import { AppLogo } from '../AppLogo'
import { AppViewPlaceMenuItems } from './AppViewPlaceMenuItems'
import { useAppIcon } from '../use-app-icons'
import type { AppInstallation, AppView } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { IconDot } from '@/components/IconDot'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { ViewNameInput } from './ViewNameInput'
import { useSettings } from '@/hooks/use-settings'
import {
  countLabel,
  installationLabel,
  startRenaming,
  useJustAdded,
  useRenaming,
  useViewCount,
  viewHistory,
  type ViewRowDrag
} from './app-views'
import type { DropSide } from '@/hooks/use-reorder-drag'
import { cn } from '@/lib/utils'

/**
 * A view placed in the sidebar, as its app's logo in the sidebar's views row; it opens the view full screen, and a
 * click while it shows goes back to its homepage. Its name shows in a tooltip under it; while the count it reports
 * (`setCount`) is above 0, a dot on the logo, like the bell's, and the number in the button's name. Double-click or F2 renames it in a field under the logo (an icon has no room
 * for one); right-click has Rename, Remove from Sidebar and App settings. Lit for a moment right after Add view.
 * Dragged among the other views (across the row's lines too), or ⌥← / ⌥→, to reorder them.
 */
export function AppViewBarButton({
  installation,
  view,
  active,
  onOpen,
  drag,
  dragging,
  dropSide,
  onMove
}: {
  installation: AppInstallation
  view: AppView
  /** The view is on screen. */
  active: boolean
  onOpen: () => void
  drag?: ViewRowDrag
  /** This button is the one being dragged. */
  dragging?: boolean
  /** Where a dragged view would land, for the line. */
  dropSide?: DropSide
  /** ⌥← / ⌥→: one place left or right. */
  onMove?: (by: -1 | 1) => void
}) {
  const settings = useSettings()
  const icon = useAppIcon(installation.app)
  const which = installationLabel(settings, installation)
  const name = which ? `${view.name} · ${which}` : view.name
  const renaming = useRenaming() === view.id
  const justAdded = useJustAdded(view.id)
  const count = useViewCount(view.id)
  const label = count === undefined ? name : `${name}, ${countLabel(count)}`
  return (
    <div {...(!renaming && drag)} className={cn('relative flex shrink-0', dragging && 'opacity-40')}>
      {dropSide && (
        <span
          aria-hidden
          className={cn('pointer-events-none absolute inset-y-1 z-10 w-0.5 rounded-full bg-primary', dropSide === 'before' ? '-left-px' : '-right-px')}
        />
      )}
      {/* The field closes itself: ↵ or leaving it keeps the name, Esc keeps the old one. */}
      <Popover open={renaming}>
        <Tooltip>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <PopoverAnchor asChild>
              <TooltipTrigger asChild>
              <Button
                variant="sidebar"
                size="icon"
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                // eslint-disable-next-line shadcn/no-restyle -- A view just added stands out for a moment, then fades into the row.
                className={cn('transition-colors duration-500', justAdded && 'bg-info/15')}
                onClick={() => (active ? viewHistory(view.id, view.path).goTo(view.path) : onOpen())}
                onDoubleClick={() => startRenaming(view.id)}
                onKeyDown={(e) => {
                  if (e.key === 'F2') startRenaming(view.id)
                  if (onMove && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    e.preventDefault()
                    onMove(e.key === 'ArrowLeft' ? -1 : 1)
                  }
                }}
              >
                <IconDot tone={count ? 'count' : undefined}>
                  <AppLogo icon={icon} name={installation.name} size="md" />
                </IconDot>
              </Button>
              </TooltipTrigger>
            </PopoverAnchor>
          </ContextMenuTrigger>
          <ContextMenuContent
            className="w-52"
            // Rename's field takes the focus: the menu must not give it back to the button.
            onCloseAutoFocus={(e) => {
              const focused = document.activeElement
              if (focused && focused !== document.body) e.preventDefault()
            }}
          >
            <AppViewPlaceMenuItems installation={installation} view={view} menu="context" />
          </ContextMenuContent>
        </ContextMenu>
        {!renaming && <TooltipContent side="bottom">{name}</TooltipContent>}
        </Tooltip>
        <PopoverContent side="bottom" align="start" padding="sm" className="w-auto">
          {renaming && <ViewNameInput installation={installation.id} view={view} className="w-48" />}
        </PopoverContent>
      </Popover>
    </div>
  )
}

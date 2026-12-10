import { useState } from 'react'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { AppViewBarButton, APP_VIEW_DRAG_TYPE, movedViewOrder, placedViews, type ViewRowDrag } from '../../../features/apps/renderer'
import { NotificationsBarButton } from '../../../features/notifications/renderer'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { useReorderDrag, type DropSide } from '@/hooks/use-reorder-drag'

/**
 * An icon button of the sidebar (the views row, Settings), with the `sidebar` Button variant: quiet at rest, tinted on
 * hover, more while what it opens is on screen (`aria-current`).
 */
export const ICON_BUTTON = 'text-muted-foreground'

/**
 * The views row, under the title-bar row and above the search: the Notifications bell, then every view placed in the
 * sidebar as its app's logo, in the user's order, each a 32 px button (its name in a tooltip) with a dot on its icon when there is something
 * to see (`IconDot`; the number is in the button's name). It wraps onto further lines when they do not fit; nothing hides
 * behind a menu. A view reorders by dragging its logo in the row (across lines too: before or after the hovered logo by
 * its middle), or with ⌥← / ⌥→ on a focused one, said aloud.
 */
export function SidebarViewsRow({
  notificationsActive,
  onNotifications,
  appView,
  onAppView
}: {
  /** The Notifications screen is showing. */
  notificationsActive: boolean
  onNotifications: () => void
  /** The id of the sidebar view shown full screen. */
  appView?: string
  onAppView: (installation: string, view: string) => void
}) {
  const settings = useSettings()
  const views = placedViews(settings, 'sidebar')
  const reorder = views.length > 1
  const move = (view: string, target: string, side: DropSide) => {
    if (view !== target) saveSettings({ type: 'app.view.order', views: movedViewOrder(settings, view, target, side) })
  }
  const { drag, dragging, dropSide } = useViewDrag(move)
  const [moved, setMoved] = useState('')
  const moveBy = (id: string, by: -1 | 1) => {
    const at = views.findIndex(({ view }) => view.id === id)
    const target = views[at + by]
    if (at < 0 || !target) return
    move(id, target.view.id, by < 0 ? 'before' : 'after')
    setMoved(`${views[at].view.name}, ${at + by + 1} of ${views.length}`)
  }

  return (
    // Each icon's name shows in a tooltip under it after 0.1 s, at once when sliding to the next one, and goes as soon
    // as the pointer leaves the icon (not kept open while the pointer moves onto it).
    <TooltipProvider delayDuration={100} disableHoverableContent>
    <div className="flex shrink-0 flex-wrap items-center gap-0.5 px-2 pb-2">
      <NotificationsBarButton active={notificationsActive} onOpen={onNotifications} className={ICON_BUTTON} />
      {views.map(({ installation, view }) => (
        <AppViewBarButton
          key={view.id}
          installation={installation}
          view={view}
          active={appView === view.id}
          onOpen={() => onAppView(installation.id, view.id)}
          drag={reorder ? drag(view.id) : undefined}
          dragging={dragging === view.id}
          dropSide={dropSide(view.id)}
          onMove={reorder ? (by) => moveBy(view.id, by) : undefined}
          className={ICON_BUTTON}
        />
      ))}
      <span aria-live="polite" className="sr-only">
        {moved}
      </span>
    </div>
    </TooltipProvider>
  )
}

/** `useReorderDrag` for the row's views: each logo's drag props, which one is dragged, where a drop would land. */
function useViewDrag(move: (view: string, target: string, side: DropSide) => void) {
  const { over, dragProps } = useReorderDrag<string>(APP_VIEW_DRAG_TYPE, move, 'horizontal')
  const [dragging, setDragging] = useState<string | null>(null)
  const drag = (id: string): ViewRowDrag => {
    const props = dragProps(id)
    return {
      ...props,
      onDragStart: (e) => {
        props.onDragStart(e)
        setDragging(id)
      },
      onDragEnd: () => {
        props.onDragEnd()
        setDragging(null)
      }
    }
  }
  const dropSide = (id: string): DropSide | undefined => (over?.item === id && dragging !== id ? over.side : undefined)
  return { drag, dragging, dropSide }
}

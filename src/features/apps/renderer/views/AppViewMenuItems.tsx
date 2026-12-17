import { HouseIcon, PencilLineIcon, PlusIcon, SettingsIcon, Trash2Icon } from 'lucide-react'
import type { AppInstallation, AppView } from '../../shared'
import { DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'
import { saveSettings } from '@/hooks/use-settings'
import { appViewActions, openAddView, PLACE_NAMES, startRenaming, useViewPath } from './app-views'
import { removeView } from './removed-views'

/**
 * ⋯ in Renshi's row. In a view: Use this page as homepage (only while away from
 * it), Create a new view from this page…, then Rename and Remove from ‹place›, then App settings.
 * Outside a view the same without the view's items; on the trip from Settings (`create` off: Add as
 * view is a button there) only App settings.
 */
export function AppViewMenuItems({
  installation,
  view,
  slot,
  sessionId,
  create = true
}: {
  installation: AppInstallation
  /** The view the app shows in; none for the app opened on its own. */
  view?: AppView
  /** The host's slot: whose Add view dialog "Create a new view from this page…" opens. */
  slot: string
  /** The session whose tab the view shows in. */
  sessionId?: string
  create?: boolean
}) {
  return (
    <>
      {view && <HomepageItems installation={installation} view={view} slot={slot} />}
      {create && (
        <>
          <DropdownMenuItem onSelect={() => openAddView(slot)}>
            <PlusIcon />
            Create a new view from this page…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {view && <ViewItems installation={installation} view={view} sessionId={sessionId} />}
      <DropdownMenuItem onSelect={() => appViewActions()?.settings(installation.id)}>
        <SettingsIcon />
        App settings
      </DropdownMenuItem>
    </>
  )
}

/** Away from the view's homepage (the bar's Home goes back to it): make the page on screen its homepage. */
function HomepageItems({ installation, view, slot }: { installation: AppInstallation; view: AppView; slot: string }) {
  const path = useViewPath(slot, view)
  if (!path || path === view.path) return null
  return (
    <>
      <DropdownMenuItem onSelect={() => saveSettings({ type: 'app.view.save', installation: installation.id, view: { ...view, path } })}>
        <HouseIcon />
        Use this page as homepage
      </DropdownMenuItem>
    </>
  )
}

function ViewItems({ installation, view, sessionId }: { installation: AppInstallation; view: AppView; sessionId?: string }) {
  return (
    <>
      <DropdownMenuItem onSelect={() => startRenaming(view.id)}>
        <PencilLineIcon />
        Rename
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={() => removeView(installation, view, sessionId)}>
        <Trash2Icon />
        Remove from {PLACE_NAMES[view.place]}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  )
}

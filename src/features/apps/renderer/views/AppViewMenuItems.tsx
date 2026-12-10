import { HouseIcon, PencilLineIcon, PlusIcon, SettingsIcon, Trash2Icon } from 'lucide-react'
import type { AppInstallation, AppView } from '../../shared'
import { DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings } from '@/hooks/use-settings'
import { appViewActions, openAddView, placeLabel, startRenaming, useViewPath } from './app-views'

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
  create = true
}: {
  installation: AppInstallation
  /** The view the app shows in; none for the app opened on its own. */
  view?: AppView
  /** The host's slot: whose Add view dialog "Create a new view from this page…" opens. */
  slot: string
  create?: boolean
}) {
  return (
    <>
      {view && <HomepageItems installation={installation} view={view} />}
      {create && (
        <>
          <DropdownMenuItem onSelect={() => openAddView(slot)}>
            <PlusIcon />
            Create a new view from this page…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {view && <ViewItems installation={installation} view={view} />}
      <DropdownMenuItem onSelect={() => appViewActions()?.settings(installation.id)}>
        <SettingsIcon />
        App settings
      </DropdownMenuItem>
    </>
  )
}

/** Away from the view's homepage (the bar's Home goes back to it): make the page on screen its homepage. */
function HomepageItems({ installation, view }: { installation: AppInstallation; view: AppView }) {
  const path = useViewPath(view)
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

function ViewItems({ installation, view }: { installation: AppInstallation; view: AppView }) {
  const projects = useProjects()
  return (
    <>
      <DropdownMenuItem onSelect={() => startRenaming(view.id)}>
        <PencilLineIcon />
        Rename
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={() => saveSettings({ type: 'app.view.remove', installation: installation.id, view: view.id })}>
        <Trash2Icon />
        Remove from {placeLabel(view, projects)}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  )
}

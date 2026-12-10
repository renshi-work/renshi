import { PencilLineIcon, SettingsIcon, Trash2Icon } from 'lucide-react'
import type { AppInstallation, AppView } from '../../shared'
import { ContextMenuItem, ContextMenuSeparator } from '@renshi/design/components/context-menu'
import { DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings } from '@/hooks/use-settings'
import { appViewActions, placeLabel, startRenaming } from './app-views'

const PARTS = {
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator }
}

/**
 * A view's own menu where it shows (its sidebar row or session tab): Rename (in place, on
 * that row or tab), Remove from ‹place› (at once), App settings.
 */
export function AppViewPlaceMenuItems({ installation, view, menu }: { installation: AppInstallation; view: AppView; menu: keyof typeof PARTS }) {
  const projects = useProjects()
  const { Item, Separator } = PARTS[menu]
  return (
    <>
      <Item onSelect={() => startRenaming(view.id)}>
        <PencilLineIcon />
        Rename
      </Item>
      <Item variant="destructive" onSelect={() => saveSettings({ type: 'app.view.remove', installation: installation.id, view: view.id })}>
        <Trash2Icon />
        Remove from {placeLabel(view, projects)}
      </Item>
      <Separator />
      <Item onSelect={() => appViewActions()?.settings(installation.id)}>
        <SettingsIcon />
        App settings
      </Item>
    </>
  )
}

import { PencilLineIcon, SettingsIcon, Trash2Icon } from 'lucide-react'
import type { AppInstallation, AppView } from '../../shared'
import { ContextMenuItem, ContextMenuSeparator } from '@renshi/design/components/context-menu'
import { DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'
import { appViewActions, PLACE_NAMES, startRenaming } from './app-views'
import { removeView } from './removed-views'

const PARTS = {
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator }
}

/**
 * A view's own menu where it shows (its sidebar row or session tab): Rename (in place, on
 * that row or tab), Remove from ‹place› (at once), App settings.
 */
export function AppViewPlaceMenuItems({ installation, view, sessionId, menu }: { installation: AppInstallation; view: AppView; sessionId?: string; menu: keyof typeof PARTS }) {
  const { Item, Separator } = PARTS[menu]
  return (
    <>
      <Item onSelect={() => startRenaming(view.id)}>
        <PencilLineIcon />
        Rename
      </Item>
      <Item variant="destructive" onSelect={() => removeView(installation, view, sessionId)}>
        <Trash2Icon />
        Remove from {PLACE_NAMES[view.place]}
      </Item>
      <Separator />
      <Item onSelect={() => appViewActions()?.settings(installation.id)}>
        <SettingsIcon />
        App settings
      </Item>
    </>
  )
}

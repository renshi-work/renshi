import { PowerIcon, SettingsIcon, SlidersHorizontalIcon, Trash2Icon } from 'lucide-react'
import {
  ContextMenuCheckboxItem,
  ContextMenuItem,
  ContextMenuSeparator
} from '@renshi/design/components/context-menu'
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'
import type { ToolbarExtension } from '../../shared'
import { ExtensionIcon } from './ExtensionIcon'

const PRIMITIVES = {
  dropdown: { Item: DropdownMenuItem, CheckboxItem: DropdownMenuCheckboxItem, Separator: DropdownMenuSeparator },
  context: { Item: ContextMenuItem, CheckboxItem: ContextMenuCheckboxItem, Separator: ContextMenuSeparator }
}

/** What can be done with one extension from the toolbar (the user's switches; whether agents can use it is Settings' only). */
export interface ExtensionActions {
  /** Opens its popup under its icon (or the puzzle's). */
  open: (item: ToolbarExtension) => void
  setPinned: (item: ToolbarExtension, pinned: boolean) => void
  setOff: (item: ToolbarExtension, off: boolean) => void
  options: (item: ToolbarExtension) => void
  remove: (item: ToolbarExtension) => void
  /** Settings, the identity's page (4a). */
  manage: () => void
}

/**
 * One extension's choices (1c's submenu, 1d's menu at the pointer): Open ‹name› (the submenu only, with a popup),
 * Pinned to the toolbar, Options, Turn off (or on), Remove from ‹identity›…; at the pointer, Manage extensions… too.
 */
export function ExtensionItems({ menu, item, identity, actions }: { menu: keyof typeof PRIMITIVES; item: ToolbarExtension; identity: string; actions: ExtensionActions }) {
  const { Item, CheckboxItem, Separator } = PRIMITIVES[menu]
  const atPointer = menu === 'context'
  return (
    <>
      {!atPointer && item.popup && !item.off && (
        <Item onSelect={() => actions.open(item)}>
          <ExtensionIcon icon={item.icon} />
          <span className="truncate">Open {item.name}</span>
        </Item>
      )}
      {!item.off && (
        <CheckboxItem checked={item.pinned} onCheckedChange={(on) => actions.setPinned(item, on === true)}>
          Pinned to the toolbar
        </CheckboxItem>
      )}
      {!item.off && <Separator />}
      {item.options && !item.off && (
        <Item onSelect={() => actions.options(item)}>
          <SlidersHorizontalIcon />
          Options
        </Item>
      )}
      <Item onSelect={() => actions.setOff(item, !item.off)}>
        <PowerIcon />
        {item.off ? 'Turn on' : 'Turn off'}
      </Item>
      <Separator />
      <Item variant="destructive" onSelect={() => actions.remove(item)}>
        <Trash2Icon />
        <span className="truncate">Remove from {identity}…</span>
      </Item>
      {atPointer && (
        <>
          <Separator />
          <Item onSelect={actions.manage}>
            <SettingsIcon />
            Manage extensions…
          </Item>
        </>
      )}
    </>
  )
}

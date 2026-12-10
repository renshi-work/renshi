import { FolderOpenIcon, SettingsIcon, SquarePenIcon, Trash2Icon } from 'lucide-react'
import { ContextMenuGroup, ContextMenuItem, ContextMenuSeparator } from '@renshi/design/components/context-menu'
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'

export type ProjectAction = 'new-session' | 'reveal' | 'settings' | 'remove'

const PARTS = {
  context: { Group: ContextMenuGroup, Item: ContextMenuItem, Separator: ContextMenuSeparator },
  dropdown: { Group: DropdownMenuGroup, Item: DropdownMenuItem, Separator: DropdownMenuSeparator }
}

/** Actions on a project, for its sidebar header's right-click and "⋯" menus. */
export function ProjectMenuItems({
  path,
  menu,
  onAction
}: {
  path: string
  menu: keyof typeof PARTS
  onAction: (action: ProjectAction, path: string) => void
}) {
  const { Group, Item, Separator } = PARTS[menu]
  const run = (action: ProjectAction) => () => onAction(action, path)
  return (
    <>
      <Group>
        <Item onSelect={run('new-session')}>
          <SquarePenIcon />
          New session
        </Item>
        <Item onSelect={run('reveal')}>
          <FolderOpenIcon />
          Open project folder
        </Item>
        <Item onSelect={run('settings')}>
          <SettingsIcon />
          Project settings
        </Item>
      </Group>
      <Separator />
      <Group>
        <Item variant="destructive" onSelect={run('remove')}>
          <Trash2Icon />
          Remove project…
        </Item>
      </Group>
    </>
  )
}

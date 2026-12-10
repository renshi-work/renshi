import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { ADD_PROJECT, type AddProjectKind } from '@/lib/add-project'
import { shortcutLabel } from '@/lib/shortcuts'

/** "Open project…" / "Clone from GitHub…", opened from `children` (the trigger). */
export function AddProjectMenu({
  children,
  align = 'start',
  onAdd
}: {
  children: ReactNode
  align?: 'start' | 'end'
  onAdd: (kind: AddProjectKind) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-60">
        <DropdownMenuGroup>
          {ADD_PROJECT.map(({ kind, label, icon: Icon, shortcut }) => (
            <DropdownMenuItem key={kind} onSelect={() => onAdd(kind)}>
              <Icon />
              {label}
              {shortcut && <DropdownMenuShortcut>{shortcutLabel(shortcut)}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

import type { ReactNode } from 'react'
import { CheckIcon, Settings2Icon } from 'lucide-react'
import type { ProjectEnvironment } from '../../../../shared/core/projects'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'

/**
 * Picks the environment a session runs against: each one with its URL and, in a git project, its branch, then
 * "Edit environments…". The trigger is the child (a blank session's composer).
 */
export function EnvironmentMenu({
  environments,
  selected,
  git,
  onSelect,
  onEdit,
  children
}: {
  environments: ProjectEnvironment[]
  /** The ProjectEnvironment.id picked now. */
  selected: string
  /** A git project: each environment shows its branch. */
  git: boolean
  onSelect: (id: string) => void
  /** Opens the project's settings at its environments. */
  onEdit: () => void
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuGroup>
          {environments.map((e) => (
            <DropdownMenuItem key={e.id} onSelect={() => onSelect(e.id)}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{e.name}</span>
                {(e.url || (git && e.branch)) && (
                  <span className="truncate text-xs text-muted-foreground">{[e.url, git && e.branch].filter(Boolean).join(' · ')}</span>
                )}
              </span>
              {e.id === selected && <CheckIcon className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onEdit}>
            <Settings2Icon />
            Edit environments…
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

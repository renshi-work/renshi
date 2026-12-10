import type { ReactNode } from 'react'
import { CheckIcon, GitBranchIcon, GitBranchPlusIcon } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import type { ProjectBranches } from '@/chat/composer/use-project-branches'

/** The choice's full words: "New branch", or "Current branch (main)" (the branch checked out in the project folder). */
export function folderModeLabel(separate: boolean, current?: string): string {
  if (separate) return 'New branch'
  return current ? `Current branch (${current})` : 'Current branch'
}

/** The trigger's short words: "New branch", or just the current branch's name (its icon tells them apart). */
export function folderModeTrigger(separate: boolean, current?: string): string {
  return separate ? 'New branch' : (current ?? 'Current branch')
}

/** The trigger's icon. */
export function FolderModeIcon({ separate }: { separate: boolean }) {
  return separate ? <GitBranchPlusIcon data-icon="inline-start" /> : <GitBranchIcon data-icon="inline-start" />
}

/**
 * Where a session of a git project works: on the branch checked out in the project folder itself ("Current
 * branch"), or on a new branch of its own in a separate copy (a git worktree, "New branch"). The trigger is the
 * child (a blank session's composer).
 */
export function FolderModeMenu({
  separate,
  branches,
  onSelect,
  children
}: {
  separate: boolean
  branches: ProjectBranches
  onSelect: (separate: boolean) => void
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuItem onSelect={() => onSelect(false)}>
          <GitBranchIcon />
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{folderModeLabel(false, branches.current)}</span>
            <span className="truncate text-xs text-muted-foreground">In your project folder, as it is</span>
          </span>
          {!separate && <CheckIcon className="ml-auto" />}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onSelect(true)}>
          <GitBranchPlusIcon />
          <span className="flex min-w-0 flex-col">
            <span className="truncate">New branch</span>
            <span className="truncate text-xs text-muted-foreground">
              {branches.base ? `Off ${branches.base}, in a separate copy` : 'In a separate copy of the project'}
            </span>
          </span>
          {separate && <CheckIcon className="ml-auto" />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

import { useEffect, useState } from 'react'
import type { BranchRow } from '../../../../shared/core/projects'
import type { CopyBranch } from '../../../../shared/core/sessions'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@renshi/design/components/command'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { branchGroups, useReason, whereLabel } from '@/chat/composer/place-menu'
import { projectsClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { ignore } from '@/lib/report'

/** The value of the "Default branch" row (search finds it by these words): no branch name holds a space. */
const DEFAULT_ROW = 'Default branch'

/**
 * The project's branches, listed at once from what git knows, then again once origin was fetched (at most once a
 * minute per project); null while loading, or git's words when it failed.
 */
function useBranchList(project: string): { rows: BranchRow[] | null; error: string } {
  const [state, setState] = useState<{ rows: BranchRow[] | null; error: string }>({ rows: null, error: '' })
  useEffect(() => {
    let live = true
    const list = () =>
      projectsClient.branchList(project).then(
        (rows) => live && setState({ rows, error: '' }),
        (err: unknown) => live && setState((s) => (s.rows ? s : { rows: null, error: errorMessage(err) }))
      )
    list().catch(ignore)
    projectsClient
      .fetchBranches(project)
      .then((answered) => (answered && live ? list() : undefined))
      .catch(ignore)
    return () => {
      live = false
    }
  }, [project])
  return state
}

/**
 * Step 3 of the branch picker: a searchable list of the project's branches. For a new branch, "Default branch" first
 * (checked until a hand pick), then every name; to pick up, the free ones, those in use (unavailable, where at the
 * right, why on hover), then those only on origin. The search holds the caret; ← in it with nothing typed goes back.
 */
export function BranchStep({
  project,
  mode,
  copy,
  defaultBase,
  onPick
}: {
  project: string
  mode: 'new' | 'existing'
  /** The copy's branch in use, when a separate copy is the choice. */
  copy?: CopyBranch
  /** The default base's name (the environment's branch, else the remote's default). */
  defaultBase?: string
  onPick: (copy: CopyBranch) => void
}) {
  const { rows, error } = useBranchList(project)
  const [search, setSearch] = useState('')
  const groups = rows && branchGroups(rows)
  const base = copy && 'base' in copy ? copy.base : undefined
  const existing = copy && 'existing' in copy ? copy.existing : undefined
  const picked = mode === 'new' ? base : existing
  // The checked row is the one highlighted as the list opens, unless it is in use now: then the first free one.
  const [value, setValue] = useState(mode === 'new' ? (base ?? DEFAULT_ROW) : (existing ?? ''))
  const taken = !!groups && mode === 'existing' && groups.inUse.some((r) => r.name === value)
  const highlighted = taken ? ((groups.free[0] ?? groups.remoteOnly[0])?.name ?? '') : value

  return (
    <Command
      className="p-0"
      value={highlighted}
      onValueChange={setValue}
      // The menu would take the letters for its own items; ← with nothing typed and Esc stay the menu's.
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'ArrowLeft' && !search)) return
        e.stopPropagation()
      }}
    >
      <CommandInput autoFocus placeholder="Search branches" value={search} onValueChange={setSearch} />
      <CommandList className="max-h-64">
        {error ? (
          <p className="p-3 text-xs text-destructive">Could not list the branches: {error}</p>
        ) : !groups ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : (
          <>
            <CommandEmpty>No branches found.</CommandEmpty>
            {mode === 'new' ? (
              <>
                <CommandGroup>
                  <CommandItem value={DEFAULT_ROW} keywords={defaultBase ? [defaultBase] : undefined} data-checked={!!copy && !('existing' in copy) && !base} onSelect={() => onPick({})}>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">Default branch</span>
                      {defaultBase && <span className="truncate text-xs text-muted-foreground">{defaultBase}</span>}
                    </span>
                  </CommandItem>
                </CommandGroup>
                <CommandSeparator />
                <CommandGroup>
                  {groups.names.map((name) => (
                    <BranchItem key={name} name={name} checked={name === picked} onSelect={() => onPick({ base: name })} />
                  ))}
                </CommandGroup>
              </>
            ) : (
              <>
                {groups.free.length + groups.inUse.length > 0 && (
                  <CommandGroup>
                    {groups.free.map((row) => (
                      <BranchItem key={row.name} name={row.name} checked={row.name === picked} onSelect={() => onPick({ existing: row.name })} />
                    ))}
                    {groups.inUse.map((row) => row.usedBy && <InUseItem key={row.name} name={row.name} use={row.usedBy} />)}
                  </CommandGroup>
                )}
                {groups.remoteOnly.length > 0 && (
                  <CommandGroup heading="Remote only">
                    {groups.remoteOnly.map((row) => (
                      <BranchItem key={row.name} name={row.name} checked={row.name === picked} onSelect={() => onPick({ existing: row.name })} />
                    ))}
                  </CommandGroup>
                )}
              </>
            )}
          </>
        )}
      </CommandList>
    </Command>
  )
}

function BranchItem({ name, checked, onSelect }: { name: string; checked: boolean; onSelect: () => void }) {
  return (
    <CommandItem value={name} title={name} data-checked={checked} onSelect={onSelect}>
      <span className="min-w-0 truncate">{name}</span>
    </CommandItem>
  )
}

/** A branch checked out elsewhere: unavailable, where at the right, why on hover (on its wrapper: a disabled row takes no pointer). */
function InUseItem({ name, use }: { name: string; use: NonNullable<BranchRow['usedBy']> }) {
  const where = whereLabel(use)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div>
          <CommandItem value={name} disabled aria-label={`${name}, open in ${where}`}>
            <span className="min-w-0 truncate">{name}</span>
            <span className="ml-auto max-w-28 shrink-0 truncate text-xs text-muted-foreground">{where}</span>
          </CommandItem>
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-64">
        {useReason(use)}
      </TooltipContent>
    </Tooltip>
  )
}

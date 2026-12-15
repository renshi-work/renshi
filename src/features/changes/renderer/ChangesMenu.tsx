import { useEffect, useRef, useState } from 'react'
import { EllipsisVerticalIcon } from 'lucide-react'
import { refLabel } from '../../../shared/core/git-refs'
import type { BranchChanges } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@renshi/design/components/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { report } from '@/lib/report'
import { commitView, type ChangesView, type PickedView } from './changes-view'
import { changesClient } from './client'
import { commitAge, fileCount } from './lib'

/** "⋮" in the list's header: the branch the changes are compared with, then which changes are listed. */
export function ChangesMenu({
  sessionId,
  view,
  uncommitted,
  changes,
  onPick
}: {
  sessionId: string
  view: ChangesView
  /** How many files are not committed. */
  uncommitted: number
  /** Undefined until first read. */
  changes: BranchChanges | undefined
  onPick: (picked: PickedView) => void
}) {
  const target = changes?.target
  const commits = changes?.commits ?? []
  const all = changes && [!changes.error && fileCount(changes.files.length), target && `since ${refLabel(target)}`].filter(Boolean).join(' · ')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label="Changes shown">
          <EllipsisVerticalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-64">
        <TargetBranch sessionId={sessionId} target={target} none={!!changes && !target} />
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={view} onValueChange={(v) => onPick({ view: v as ChangesView, subject: commits.find((c) => commitView(c.sha) === v)?.subject })}>
          <ViewItem view="all" title="All changes" detail={all} />
          <ViewItem view="uncommitted" title="Uncommitted changes" detail={fileCount(uncommitted)} disabled={!uncommitted} />
          {commits.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Commits</DropdownMenuLabel>
              {commits.map((c) => (
                <ViewItem
                  key={c.sha}
                  view={commitView(c.sha)}
                  title={c.subject}
                  detail={[c.sha.slice(0, 7), commitAge(c.at), !c.pushed && 'Not pushed'].filter(Boolean).join(' · ')}
                />
              ))}
            </>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ViewItem({ view, title, detail, disabled }: { view: ChangesView; title: string; detail?: string; disabled?: boolean }) {
  return (
    <DropdownMenuRadioItem value={view} disabled={disabled}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </DropdownMenuRadioItem>
  )
}

/** The menu's first row: the target branch, and the repository's branches in its submenu. Picking one leaves the menu open on the new counts. */
function TargetBranch({ sessionId, target, none }: { sessionId: string; target: string | undefined; /** Read, and there is none. */ none: boolean }) {
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const pick = (branch: string) => {
    // The search field goes with the submenu: the focus returns to the row, so the menu keeps its keys.
    row.current?.focus()
    setOpen(false)
    if (branch !== target) report(changesClient.setTargetBranch(sessionId, branch), 'Could not change the target branch')
  }
  return (
    <DropdownMenuSub open={open} onOpenChange={setOpen}>
      <DropdownMenuSubTrigger ref={row}>
        <span className="shrink-0 text-muted-foreground">Target branch</span>
        <span className="min-w-0 flex-1 truncate text-right">{none ? 'None' : target && refLabel(target)}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-56 p-0">
        <BranchList sessionId={sessionId} target={target} onPick={pick} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

function BranchList({ sessionId, target, onPick }: { sessionId: string; target: string | undefined; onPick: (branch: string) => void }) {
  const [branches, setBranches] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    changesClient.branches(sessionId).then(
      (list) => !cancelled && setBranches(list),
      (err: unknown) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [sessionId])

  useEffect(() => {
    // After the submenu took the focus for itself (opened from the keyboard).
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])

  // The current one first: it is the row highlighted as the list opens.
  const listed = branches && target && branches.includes(target) ? [target, ...branches.filter((b) => b !== target)] : branches

  return (
    <Command
      // The menu would take the letters for its own items and ← for closing the submenu, which it still does with nothing typed.
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' || search) e.stopPropagation()
      }}
    >
      <CommandInput ref={input} variant="plain" placeholder="Search branches" value={search} onValueChange={setSearch} />
      <CommandList>
        {error ? (
          <p className="p-3 text-xs text-destructive">{error}</p>
        ) : listed === null ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : (
          <>
            <CommandEmpty>No branches found.</CommandEmpty>
            <CommandGroup>
              {listed.map((branch) => (
                <CommandItem key={branch} value={branch} title={branch} data-checked={branch === target} onSelect={() => onPick(branch)}>
                  <span className="min-w-0 truncate">{branch}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </Command>
  )
}

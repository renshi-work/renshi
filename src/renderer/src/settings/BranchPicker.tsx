import { useState } from 'react'
import { CheckIcon, ChevronDownIcon, GitBranchIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@renshi/design/components/command'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { projectsClient } from '@/lib/clients'
import { ignore } from '@/lib/report'

/**
 * Picks a branch of a git project: its local and origin branches, any typed name,
 * or none (the remote's default branch).
 */
export function BranchPicker({ cwd, value, onChange }: { cwd: string; value?: string; onChange: (branch: string) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [branches, setBranches] = useState<string[] | null>(null)
  const [fallback, setFallback] = useState<string | null>(null)
  const typed = search.trim()

  const openChange = (next: boolean) => {
    setOpen(next)
    setSearch('')
    if (!next) return
    void projectsClient.branches(cwd).then(setBranches).catch(ignore)
    void projectsClient.defaultBase(cwd).then(setFallback).catch(ignore)
  }
  const pick = (branch: string) => {
    setOpen(false)
    if (branch !== (value ?? '')) onChange(branch)
  }

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="w-64 justify-start font-mono text-xs">
          <GitBranchIcon data-icon="inline-start" />
          <span className="truncate">{value || 'Default branch'}</span>
          <ChevronDownIcon data-icon="inline-end" className="ml-auto" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-0 p-0">
        <Command>
          <CommandInput placeholder="Search or type a branch" value={search} onValueChange={setSearch} />
          <CommandList>
            {branches === null ? (
              <div className="flex justify-center py-4">
                <Spinner />
              </div>
            ) : (
              <>
                <CommandEmpty>No branches found.</CommandEmpty>
                {typed && !branches.includes(typed) && (
                  <CommandGroup forceMount>
                    <CommandItem forceMount value={`use:${typed}`} onSelect={() => pick(typed)}>
                      <GitBranchIcon />
                      <span className="truncate">Use “{typed}”</span>
                    </CommandItem>
                  </CommandGroup>
                )}
                <CommandGroup>
                  <CommandItem value="default branch remote" onSelect={() => pick('')}>
                    <span className="flex min-w-0 flex-col">
                      <span>Default branch</span>
                      <span className="truncate font-mono text-xs text-muted-foreground">{fallback ?? 'the remote’s default'}</span>
                    </span>
                    {!value && <CheckIcon className="ml-auto" />}
                  </CommandItem>
                </CommandGroup>
                {branches.length > 0 && <CommandSeparator />}
                <CommandGroup heading="Branches">
                  {branches.map((branch) => (
                    <CommandItem key={branch} value={branch} className="font-mono text-xs" onSelect={() => pick(branch)}>
                      <span className="truncate">{branch}</span>
                      {branch === value && <CheckIcon className="ml-auto" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

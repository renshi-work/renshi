import { useQuery, useStored } from '@renshi/app'
import { Badge, Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger, Skeleton } from '@renshi/ui'
import { PlusIcon, XIcon } from 'lucide-react'
import { loadTeams } from './data'

/** The key the picked teams are saved under (shell.tsx reads it too). */
export const TEAMS = 'teams'

/**
 * The page Renshi shows under Settings → Linear (the manifest's `"settings": true`): the teams whose
 * issues the views list. None picked = every team, the default. Saved with useStored, so the
 * views already open follow at once.
 */
export function LinearSettings() {
  const [teams, setTeams, loaded] = useStored<string[]>(TEAMS, [])
  const all = useQuery(() => loadTeams())
  const picked = (all.data ?? []).filter((t) => teams.includes(t.id))
  const toggle = (id: string) => setTeams(teams.includes(id) ? teams.filter((t) => t !== id) : [...teams, id])

  return (
    <div className="p-4">
      <div className="flex min-h-8 items-center gap-3">
        <span className="text-sm font-medium">Teams</span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {!loaded || all.loading ? (
            <Skeleton className="h-6 w-32" />
          ) : all.error ? (
            <span className="text-sm text-destructive">{all.error}</span>
          ) : (
            <>
              {picked.length === 0 && <span className="text-sm text-muted-foreground">All teams</span>}
              {picked.map((t) => (
                <Badge key={t.id} variant="secondary" className="gap-1 pr-1">
                  {t.name}
                  <button type="button" aria-label={`Remove ${t.name}`} className="rounded-sm opacity-60 hover:opacity-100" onClick={() => toggle(t.id)}>
                    <XIcon className="size-3" />
                  </button>
                </Badge>
              ))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="xs">
                    <PlusIcon data-icon="inline-start" />
                    {picked.length ? 'Add' : 'Pick teams'}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {(all.data ?? []).map((t) => (
                    <DropdownMenuCheckboxItem
                      key={t.id}
                      checked={teams.includes(t.id)}
                      // Stays open: several teams in a row.
                      onSelect={(e) => {
                        e.preventDefault()
                        toggle(t.id)
                      }}
                    >
                      <span className="truncate">{t.name}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{t.key}</span>
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

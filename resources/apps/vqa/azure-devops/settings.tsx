import { useNavigate } from 'react-router'
import { useState } from 'react'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, Field, FieldLabel, Popover, PopoverContent, PopoverTrigger, RadioGroup, RadioGroupItem, Skeleton, Spinner, StatusDot } from '@renshi/ui'
import { useEmbedded, useQuery, useStored } from '@renshi/app'
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, XIcon } from 'lucide-react'
import { ado } from './data'
import { NAME_STYLES, type NameStyle } from './names'
import { attempt, Trouble, useNameStyle, usePersonName } from './parts'
import type { Person, Project, Scope } from './types'
import { Button, CommandGroup } from './ui'

/**
 * The teams the lists cover, each in its project (several in one project if need be): their projects' work items, each
 * team's sprints and backlog. Asked once, when Azure DevOps is installed, with the projects of the user's recent work and
 * their default teams; then the page Renshi shows under Settings → Azure DevOps, with how people's names read. Saved
 * with useStored, so the open pages follow at once.
 */
export function AdoSettings() {
  const navigate = useNavigate()
  // Full window (just installed, or reopened where it was left), Done leads to the work items; under Settings there is nowhere to go.
  const embedded = useEmbedded()
  const [saved, setSaved, read] = useStored<Scope[]>('scope', [])
  const { data, reload } = useQuery(() =>
    attempt(async () => {
      const [me, projects, recent] = await Promise.all([ado.me(), ado.projects(), ado.recentProjects()])
      const first = await Promise.all(recent.slice(0, 5).map(async (project) => ({ project, team: await ado.defaultTeam(project) })))
      return { me, projects, first }
    })
  )

  if (data?.error)
    return (
      <div className="p-4">
        <Trouble error={data.error} onRetry={reload} />
      </div>
    )
  if (!data || !read)
    return (
      <div className="flex max-w-xl flex-col gap-4 p-4">
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-24 w-full" />
      </div>
    )

  const { me, projects, first } = data.value
  const picked = saved.length ? saved : first
  const same = (a: Scope, b: Scope) => a.project === b.project && a.team === b.team

  return (
    <div className="flex max-w-xl flex-col gap-4 p-4">
      <span className="flex items-center gap-2 text-muted-foreground">
        <StatusDot status="idle" />
        Connected to dev.azure.com/{me.org} as {me.name}
      </span>
      <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-medium text-muted-foreground">Teams</h3>
          <p className="text-muted-foreground">The lists show the work items of their projects, and each team's sprints and backlog.</p>
        </div>
        {picked.length > 0 && (
          <ul className="flex flex-col">
            {picked.map((s) => (
              <li key={`${s.project}:${s.team}`} className="flex h-8 min-w-0 items-center gap-1.5 text-sm">
                <span className="max-w-1/2 shrink-0 truncate text-muted-foreground">{s.project}</span>
                <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{s.team}</span>
                {/* The lists need at least one. */}
                {picked.length > 1 && (
                  <Button size="icon-sm" variant="ghost" className="ml-auto shrink-0 text-muted-foreground" aria-label={`Remove ${s.team} (${s.project})`} onClick={() => setSaved(picked.filter((x) => !same(x, s)))}>
                    <XIcon />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <AddTeam projects={projects} picked={picked} onAdd={(s) => setSaved([...picked, s])} />
      </div>
      <NamesCard me={me} />
      {!embedded && (
        <Button
          className="self-end"
          disabled={!picked.length}
          onClick={() => {
            setSaved(picked)
            void navigate('/')
          }}
        >
          Done
        </Button>
      )}
    </div>
  )
}

/**
 * Add a team: its project first, then one of the project's teams (its default team on top). A project can have dozens
 * of teams, and an organization dozens of projects: both are searched. Backspace in an empty search goes back.
 */
function AddTeam({ projects, picked, onAdd }: { projects: Project[]; picked: Scope[]; onAdd: (scope: Scope) => void }) {
  const [open, setOpen] = useState(false)
  const [project, setProject] = useState<string>()
  const [text, setText] = useState('')
  const teams = useQuery(
    async () => {
      if (!project) return undefined
      const [all, first] = await Promise.all([ado.teams(project), ado.defaultTeam(project).catch(() => '')])
      const names = all.map((t) => t.name).sort((a, b) => Number(b === first) - Number(a === first) || a.localeCompare(b))
      return { project, names, first }
    },
    [project],
    { key: 'project-teams', fresh: 10 * 60_000 }
  )
  const listed = teams.data?.project === project ? teams.data : undefined
  const go = (to?: string) => {
    setProject(to)
    setText('')
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) go(undefined)
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="self-start font-normal">
          <PlusIcon data-icon="inline-start" />
          Add a team
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <Command
          key={project ?? ''}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !text && project) go(undefined)
          }}
        >
          {project && (
            <Button size="sm" variant="ghost" className="m-1 mb-0 justify-start self-start font-normal text-muted-foreground" onClick={() => go(undefined)}>
              <ChevronLeftIcon data-icon="inline-start" />
              <span className="truncate">{project}</span>
            </Button>
          )}
          {/* Kept in the search when the list turns to the project's teams. */}
          <CommandInput autoFocus placeholder={project ? 'Search teams' : 'Search projects'} value={text} onValueChange={setText} />
          <CommandList>
            {!project ? (
              <CommandGroup>
                <CommandEmpty>No results</CommandEmpty>
                {projects.map((p) => (
                  <CommandItem key={p.id} value={p.name} onSelect={() => go(p.name)}>
                    <span className="truncate">{p.name}</span>
                    <ChevronRightIcon className="ml-auto text-muted-foreground" />
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : listed ? (
              <CommandGroup>
                <CommandEmpty>No results</CommandEmpty>
                {listed.names.map((team) => {
                  const added = picked.some((s) => s.project === project && s.team === team)
                  return (
                    <CommandItem
                      key={team}
                      value={team}
                      disabled={added}
                      data-checked={added}
                      onSelect={() => {
                        onAdd({ project, team })
                        setOpen(false)
                        go(undefined)
                      }}
                    >
                      <span className="flex-1 truncate">{team}</span>
                      {team === listed.first && <span className="shrink-0 text-muted-foreground">Default</span>}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : teams.error ? (
              <p className="p-2 text-sm text-muted-foreground">{teams.error}</p>
            ) : (
              <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
                <Spinner className="size-3.5" />
                Loading teams
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/**
 * How people's names read everywhere in the app. Each way is shown as the user's own name reads in it: what Azure DevOps
 * keeps in each differs between organizations. When the two are the same for the user, the ways are said in words.
 */
function NamesCard({ me }: { me: Person }) {
  const [style, setStyle] = useNameStyle()
  const theirs = usePersonName('provider')
  const yours: Record<NameStyle, string> = { provider: theirs(me), custom: me.name }
  const same = yours.provider === yours.custom
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
      <h3 className="font-medium text-muted-foreground">Display of names</h3>
      <RadioGroup value={style === 'custom' ? 'custom' : 'provider'} onValueChange={(v) => setStyle(v as NameStyle)} className="gap-2.5">
        {NAME_STYLES.map((s) => (
          <Field key={s.style} orientation="horizontal">
            <RadioGroupItem value={s.style} id={`names-${s.style}`} />
            <FieldLabel htmlFor={`names-${s.style}`} className="min-w-0 font-normal">
              <span className="truncate">{same ? s.label : yours[s.style]}</span>
            </FieldLabel>
          </Field>
        ))}
      </RadioGroup>
    </div>
  )
}

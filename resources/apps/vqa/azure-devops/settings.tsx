import { useNavigate } from 'react-router'
import { Button, Field, FieldLabel, RadioGroup, RadioGroupItem, Skeleton, StatusDot } from '@renshi/ui'
import { useEmbedded, useQuery, useStored } from '@renshi/app'
import { CheckIcon, ChevronDownIcon, PlusIcon } from 'lucide-react'
import { ado } from './data'
import { NAME_STYLES, type NameStyle } from './names'
import { attempt, Picker, Trouble, useNameStyle, usePersonName } from './parts'
import type { Person, Scope } from './types'

/** With more projects than this, only the picked ones show, the others behind a search. */
const FEW = 12

/**
 * The projects the lists cover and, for each, the team whose sprints and backlog they show: asked once, when Azure
 * DevOps is installed, with the projects of the user's recent work and their default teams; then the page Renshi shows
 * under Settings → Azure DevOps, with how people's names read. Saved with useStored, so the open pages follow at once.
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
  const has = (name: string) => picked.some((s) => s.project === name)
  // The lists need at least one.
  const toggle = async (name: string) => {
    if (has(name)) return picked.length > 1 && setSaved(picked.filter((s) => s.project !== name))
    const team = await ado.defaultTeam(name).catch(() => `${name} Team`)
    setSaved([...picked, { project: name, team }])
  }
  const shown = projects.length > FEW ? projects.filter((p) => has(p.name)) : projects
  const rest = projects.length - shown.length

  return (
    <div className="flex max-w-xl flex-col gap-4 p-4">
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <StatusDot status="idle" />
        Connected to dev.azure.com/{me.org} as {me.name}
      </span>
      <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
        <h3 className="text-xs font-medium text-muted-foreground">Projects</h3>
        <div className="flex flex-wrap gap-1.5">
          {shown.map((p) => {
            const on = has(p.name)
            return (
              <Button key={p.id} size="sm" variant={on ? 'secondary' : 'outline'} aria-pressed={on} className="max-w-full font-normal" onClick={() => void toggle(p.name)}>
                {on && <CheckIcon data-icon="inline-start" />}
                <span className="truncate">{p.name}</span>
              </Button>
            )
          })}
          {rest > 0 && (
            <Picker
              options={projects.map((p) => ({ value: p.name, label: p.name }))}
              value={picked.map((s) => s.project)}
              multi
              onChange={(names) => {
                const changed = names.find((n) => !has(n)) ?? picked.find((s) => !names.includes(s.project))?.project
                if (changed) void toggle(changed)
              }}
              placeholder="Search projects"
            >
              <Button size="sm" variant="outline" className="font-normal" aria-label={`${rest} more projects`}>
                <PlusIcon data-icon="inline-start" />
                {rest}
              </Button>
            </Picker>
          )}
        </div>
      </div>
      {picked.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
          <h3 className="text-xs font-medium text-muted-foreground">Teams: their sprints and backlog</h3>
          {picked.map((s) => (
            <TeamRow key={s.project} scope={s} onChange={(team) => setSaved(picked.map((x) => (x.project === s.project ? { ...x, team } : x)))} />
          ))}
        </div>
      )}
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

function TeamRow({ scope, onChange }: { scope: Scope; onChange: (team: string) => void }) {
  const teams = useQuery(() => ado.teams(scope.project), [scope.project], { key: 'teams', fresh: 10 * 60_000 })
  const names = teams.data?.map((t) => t.name) ?? []
  // A project can have dozens of teams: a searchable list rather than a select.
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-40 shrink-0 truncate">{scope.project}</span>
      <Picker
        options={(names.includes(scope.team) ? names : [scope.team, ...names]).map((n) => ({ value: n, label: n }))}
        value={[scope.team]}
        onChange={([team]) => team && team !== scope.team && onChange(team)}
        placeholder="Search teams"
        wide
      >
        <Button size="sm" variant="outline" className="min-w-0 flex-1 justify-between font-normal" disabled={!teams.data} aria-label={`Team for ${scope.project}`}>
          <span className="truncate">{scope.team}</span>
          <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </Picker>
    </div>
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
      <div className="flex flex-col gap-0.5">
        <h3 className="text-xs font-medium text-muted-foreground">People&apos;s names</h3>
        <p className="text-xs text-muted-foreground">Azure DevOps keeps two names for each person.{same ? '' : ' Here are yours.'}</p>
      </div>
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

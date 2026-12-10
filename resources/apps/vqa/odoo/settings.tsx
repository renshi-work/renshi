import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { Button, Skeleton, StatusDot } from '@renshi/ui'
import { useEmbedded, useQuery, useStored } from '@renshi/app'
import { BuildingIcon, CheckIcon, PlusIcon } from 'lucide-react'
import { odoo } from './data'
import { attempt, Picker, Trouble } from './parts'
import type { Project } from './types'

/** With more projects than this in a company, only the picked ones show, the others behind a search. */
const FEW = 12

/**
 * Which projects the lists cover: asked once, when Odoo is installed (the manifest's `setup`), grouped by company, the
 * user's starred projects ticked; then the page Renshi shows under Settings → Odoo. None ticked means all. Saved with
 * useStored ('projects'), so the open pages (and server.ts's checks) follow at once.
 */
export function OdooSettings() {
  const navigate = useNavigate()
  // Full window (just installed, or reopened where it was left), Done leads to the tasks; under Settings → Odoo there is nowhere to go.
  const embedded = useEmbedded()
  const [saved, setSaved, read] = useStored<number[]>('projects', [])
  // Until the user answers, the starred projects are ticked.
  const [answered, setAnswered, readAnswered] = useStored<boolean>('projects-answered', false)
  const { data, reload } = useQuery(() =>
    attempt(async () => {
      const [me, projects] = await Promise.all([odoo.me(), odoo.projects()])
      return { me, projects }
    })
  )

  // The starred projects are ticked for the user: kept as the answer until they change it, so the lists cover what shows.
  const starred = data?.value?.projects.filter((p) => p.favorite).map((p) => p.id)
  useEffect(() => {
    if (!starred || !read || !readAnswered || answered) return
    if (!saved.length) setSaved(starred)
    setAnswered(true)
    // Once, when all is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!starred, read, readAnswered, answered])

  if (data?.error)
    return (
      <div className="p-4">
        <Trouble error={data.error} onRetry={reload} />
      </div>
    )
  if (!data || !read || !readAnswered)
    return (
      <div className="flex max-w-xl flex-col gap-4 p-4">
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-24 w-full" />
      </div>
    )

  const { me, projects } = data.value
  const picked = answered || saved.length ? saved : (starred ?? [])
  const set = (ids: number[]) => {
    setSaved(ids)
    setAnswered(true)
  }
  const toggle = (id: number) => set(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])
  // By company, those of no company last.
  const companies = [...new Map(projects.map((p) => [p.company?.id ?? 0, p.company?.name ?? ''])).entries()].sort(([a, an], [b, bn]) => (!a ? 1 : !b ? -1 : an.localeCompare(bn)))

  return (
    <div className="flex max-w-xl flex-col gap-4 p-4">
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <StatusDot status="idle" />
        Connected to {hostOf(me.site)} as {me.name} · Odoo {me.major}
      </span>
      <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
        <h3 className="text-xs font-medium text-muted-foreground">Projects</h3>
        {companies.map(([id, name]) => (
          <Company
            key={id}
            name={companies.length > 1 ? name || 'Shared by all companies' : undefined}
            projects={projects.filter((p) => (p.company?.id ?? 0) === id)}
            picked={picked}
            onToggle={toggle}
            onPick={(ids) => set([...picked.filter((p) => !projects.some((x) => x.id === p && (x.company?.id ?? 0) === id)), ...ids])}
          />
        ))}
        {!projects.length && <span className="text-sm text-muted-foreground">No project</span>}
      </div>
      {!embedded && (
        <Button
          className="self-end"
          onClick={() => {
            set(picked)
            void navigate('/')
          }}
        >
          Done
        </Button>
      )}
    </div>
  )
}

const hostOf = (site: string) => {
  try {
    return new URL(site).host
  } catch {
    return site
  }
}

function Company({ name, projects, picked, onToggle, onPick }: { name?: string; projects: Project[]; picked: number[]; onToggle: (id: number) => void; onPick: (ids: number[]) => void }) {
  const shown = projects.length > FEW ? projects.filter((p) => picked.includes(p.id)) : projects
  const rest = projects.length - shown.length
  return (
    <div className="flex flex-col gap-1.5">
      {name && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <BuildingIcon className="size-3" />
          {name}
        </span>
      )}
      <div className="flex flex-wrap gap-1.5">
        {shown.map((p) => {
          const on = picked.includes(p.id)
          return (
            <Button key={p.id} size="sm" variant={on ? 'secondary' : 'outline'} aria-pressed={on} className="max-w-full font-normal" onClick={() => onToggle(p.id)}>
              {on && <CheckIcon data-icon="inline-start" />}
              <span className="truncate">{p.name}</span>
            </Button>
          )
        })}
        {rest > 0 && (
          <Picker
            options={projects.map((p) => ({ value: String(p.id), label: p.name }))}
            value={picked.filter((id) => projects.some((p) => p.id === id)).map(String)}
            multi
            onChange={(ids) => onPick(ids.map(Number))}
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
  )
}

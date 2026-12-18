import type { ReactNode } from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { APP_PLACES, appPlaces, projectProblem, projectsLabel, toggledProjects, type AppManifest, type AppPlace, type AppView } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { PLACE_NAMES, placeIcon } from './app-views'

/** Where a view shows: a place, and of which projects' sessions (unset = every one). */
export type Where = Pick<AppView, 'place' | 'projects'>
type Rules = Pick<AppManifest, 'places' | 'repository'> | undefined

/**
 * Where a view of an app shows, the same control wherever it is asked (Install, Add view): Sidebar or Sessions, then of
 * which projects. An app in sessions only has no place to pick, only its projects. `taken`: places that show the page already.
 */
export function PlaceField({ manifest, where, onChange, taken }: { manifest: Rules; where: Where; onChange: (where: Where) => void; taken?: (place: AppPlace) => boolean }) {
  const places = appPlaces(manifest)
  const onlySessions = !places.includes('sidebar')
  return (
    <Field>
      <FieldLabel id="view-place">{onlySessions ? 'Show in the sessions of' : 'Show in'}</FieldLabel>
      {!onlySessions && (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-labelledby="view-place"
          value={where.place}
          onValueChange={(v) => v && v !== where.place && onChange({ place: v as AppPlace })}
        >
          {APP_PLACES.filter((place) => places.includes(place)).map((place) => {
            const done = !!taken?.(place)
            const Icon = done ? CheckIcon : placeIcon({ place })
            return (
              <ToggleGroupItem key={place} value={place} disabled={done}>
                <Icon />
                {PLACE_NAMES[place]}
              </ToggleGroupItem>
            )
          })}
        </ToggleGroup>
      )}
      {where.place === 'sessions' && (
        <ProjectsMenu manifest={manifest} projects={where.projects} onChange={(projects) => onChange({ place: 'sessions', ...(projects && { projects }) })}>
          <Button type="button" variant="outline" size="sm" aria-labelledby="view-place view-projects" className="w-full justify-between">
            <span className="min-w-0 truncate font-normal">
              <ProjectsValue projects={where.projects} />
            </span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </ProjectsMenu>
      )}
    </Field>
  )
}

function ProjectsValue({ projects }: { projects: string[] | undefined }) {
  const known = useProjects()
  return (
    <span id="view-projects" className="min-w-0 truncate">
      {projectsLabel(projects, known)}
    </span>
  )
}

/**
 * All projects, or the ticked ones. A project "All projects" leaves out (no Git, for an app made for it) says why and can
 * still be ticked. Open while the user ticks.
 */
export function ProjectsMenu({ manifest, projects, onChange, align = 'start', children }: { manifest: Rules; projects: string[] | undefined; onChange: (projects: string[] | undefined) => void; align?: 'start' | 'end'; children: ReactNode }) {
  const known = useProjects()
  const allowed = known.filter((p) => !projectProblem(manifest, p)).map((p) => p.path)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="max-h-80 w-(--radix-dropdown-menu-trigger-width) min-w-64 overflow-y-auto">
        <DropdownMenuCheckboxItem checked={!projects} onSelect={(e) => e.preventDefault()} onCheckedChange={() => onChange(undefined)}>
          All projects
        </DropdownMenuCheckboxItem>
        {known.length > 0 && <DropdownMenuSeparator />}
        {known.map((project) => {
          const problem = projectProblem(manifest, project)
          return (
            <DropdownMenuCheckboxItem
              key={project.path}
              checked={projects ? projects.includes(project.path) : !problem}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => onChange(toggledProjects(projects, project.path, allowed))}
            >
              <ProjectAvatar path={project.path} />
              <span className="min-w-0 truncate">{project.name}</span>
              {problem && !projects?.includes(project.path) && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{problem}</span>}
            </DropdownMenuCheckboxItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

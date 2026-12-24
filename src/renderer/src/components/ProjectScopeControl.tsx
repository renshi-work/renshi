import { useId } from 'react'
import { FolderIcon, LayersIcon } from 'lucide-react'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Switch } from '@renshi/design/components/switch'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { ProjectAvatar } from './ProjectAvatar'

/** One row of the card: a project, open or removed. */
export interface ScopeProject {
  path: string
  name: string
}

/**
 * Which projects something is in (a skill, tracing, a browser identity), the same everywhere: All projects / Selected
 * projects (without `onAll`, no choice: the card alone), then under Selected one switch per project, the open ones in
 * the project list's order, then `extra`, removed ones still on, so they can be switched off. Nothing under the group
 * without a project. Each switch is applied at once; a refused one shows the stored value again.
 */
export function ProjectScopeControl({
  label,
  all,
  projects,
  extra = [],
  isOn,
  onAll,
  onToggle
}: {
  /** The thing's name, for each switch's: "<label> in <project>". */
  label: string
  /** All projects on; ignored without `onAll`. */
  all?: boolean
  projects: ScopeProject[]
  extra?: ScopeProject[]
  isOn: (path: string) => boolean
  onAll?: (all: boolean) => void
  onToggle: (path: string, on: boolean) => void
}) {
  const base = useId()
  const grouped = !!onAll
  const rows = [...projects, ...extra.filter((e) => !projects.some((p) => p.path === e.path))]
  return (
    <>
      {grouped && (
        <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={all ? 'all' : 'selected'} onValueChange={(v) => v && onAll(v === 'all')}>
          <ToggleGroupItem value="all">
            <LayersIcon data-icon="inline-start" />
            All projects
          </ToggleGroupItem>
          <ToggleGroupItem value="selected">
            <FolderIcon data-icon="inline-start" />
            Selected projects
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      {(!grouped || !all) && rows.length > 0 && (
        <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
          {rows.map(({ path, name }, i) => {
            const id = `${base}-${i}`
            return (
              <Field key={path} orientation="horizontal" className="h-12 px-4">
                <FieldLabel htmlFor={id} variant="option" className="flex min-w-0 flex-1 items-center gap-2.5">
                  <ProjectAvatar path={path} size="md" />
                  <span className="truncate font-medium">{name}</span>
                </FieldLabel>
                <Switch id={id} aria-label={`${label} in ${name}`} checked={isOn(path)} onCheckedChange={(on) => onToggle(path, on)} />
              </Field>
            )
          })}
        </div>
      )}
    </>
  )
}

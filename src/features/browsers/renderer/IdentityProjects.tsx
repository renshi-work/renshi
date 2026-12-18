import type { BrowserIdentity } from '../shared'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Switch } from '@renshi/design/components/switch'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { projectName } from '@/lib/sessions'

/**
 * The identity page's Projects row: a switch per project (in the projects' order, then removed projects that still
 * have the identity, so they can be switched off). On gives the identity to the project, off takes it away (its
 * sign-ins and open browsers stay). Nothing when there are no projects.
 */
export function IdentityProjects({ identity, onChange }: { identity: BrowserIdentity; onChange: (project: string, given: boolean) => void }) {
  const projects = useProjects()
  const settings = useSettings()
  const given = new Set(
    Object.entries(settings.projects)
      .filter(([, p]) => p.browserIdentities?.some((i) => i.identity === identity.id))
      .map(([path]) => path)
  )
  const rows = [
    ...projects.map((p) => ({ path: p.path, name: p.name })),
    ...[...given].filter((path) => !projects.some((p) => p.path === path)).map((path) => ({ path, name: projectName(path) }))
  ]
  if (!rows.length) return null
  return (
    <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
      {rows.map(({ path, name }) => {
        const id = `identity-project-${path}`
        return (
          <Field key={path} orientation="horizontal" className="h-12 px-4">
            <FieldLabel htmlFor={id} variant="option" className="flex min-w-0 flex-1 items-center gap-2.5">
              <ProjectAvatar path={path} />
              <span className="truncate">{name}</span>
            </FieldLabel>
            <Switch id={id} checked={given.has(path)} onCheckedChange={(on) => onChange(path, on)} />
          </Field>
        )
      })}
    </div>
  )
}

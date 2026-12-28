import type { BrowserIdentity } from '../shared'
import { ProjectScopeControl } from '@/components/ProjectScopeControl'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { projectName } from '@/lib/sessions'

/**
 * The identity page's Projects row: core's projects card, without All projects (identities have none): a switch per
 * project, then removed projects that still have the identity, so they can be switched off. On gives the identity to
 * the project, off takes it away (its sign-ins and open browsers stay). Nothing when there are no projects.
 */
export function IdentityProjects({ identity, onChange }: { identity: BrowserIdentity; onChange: (project: string, given: boolean) => void }) {
  const projects = useProjects()
  const settings = useSettings()
  const given = new Set(
    Object.entries(settings.projects)
      .filter(([, p]) => p.browserIdentities?.some((i) => i.identity === identity.id))
      .map(([path]) => path)
  )
  return (
    <ProjectScopeControl
      label={identity.name}
      projects={projects}
      extra={[...given].map((path) => ({ path, name: projectName(path) }))}
      isOn={(path) => given.has(path)}
      onToggle={onChange}
    />
  )
}

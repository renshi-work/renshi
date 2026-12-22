import type { TracingSettings } from '../shared'
import { ProjectScopeControl } from '@/components/ProjectScopeControl'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings, useSettings } from '@/hooks/use-settings'

/**
 * All projects / Selected projects, then, for Selected, one switch per project: the same switch as the project's
 * Tracing tab (`ProjectSettings.traced`).
 */
export function TracingProjects({ tracing }: { tracing: TracingSettings }) {
  const settings = useSettings()
  const projects = useProjects()
  return (
    <ProjectScopeControl
      label="Tracing"
      all={tracing.scope === 'all'}
      projects={projects}
      isOn={(path) => settings.projects[path]?.traced === true}
      onAll={(all) => saveSettings({ type: 'tracing.set', patch: { scope: all ? 'all' : 'selected' } })}
      onToggle={(project, traced) => saveSettings({ type: 'tracing.project', project, traced })}
    />
  )
}

import { inScope, withAll, withProject, type ProjectScope } from '../../../shared/core/project-scope'
import type { AppSkill } from '../shared'
import { skillAppProjects, useAppProjects } from './use-app-projects'
import { ProjectScopeControl } from '@/components/ProjectScopeControl'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { projectName } from '@/lib/sessions'

/**
 * A skill page's Projects tab: the projects it is in, applied at once (`skill.scope`, `skill.project`), or, for a skill
 * not created yet, its `draft` that Create saves. An app's skill lists only the projects its app is in.
 */
export function SkillProjects({ skill, draft }: { skill: Pick<AppSkill, 'id' | 'name' | 'app'>; draft?: { scope?: ProjectScope; onChange: (scope: ProjectScope) => void } }) {
  const settings = useSettings()
  const open = useProjects()
  const projects = skillAppProjects(open, skill.app?.id, useAppProjects())
  const scope = draft ? draft.scope : settings.skillProjects[skill.id]
  const paths = open.map((p) => p.path)
  const removed = (scope?.projects ?? []).filter((path) => !paths.includes(path)).map((path) => ({ path, name: projectName(path) }))
  return (
    <ProjectScopeControl
      label={skill.name || 'This skill'}
      all={!scope || scope.all}
      projects={projects}
      extra={removed}
      isOn={(path) => inScope(scope, path)}
      onAll={(all) => (draft ? draft.onChange(withAll(scope, all, paths)) : saveSettings({ type: 'skill.scope', id: skill.id, all }))}
      onToggle={(project, on) => (draft ? draft.onChange(withProject(scope, project, on, paths)) : saveSettings({ type: 'skill.project', id: skill.id, project, on }))}
    />
  )
}

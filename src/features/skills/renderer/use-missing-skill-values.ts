import type { ProjectSettings } from '../../../shared/core/projects'
import { missingSkillValues, projectListedSkills } from './skill-list'
import { useAppProjects } from './use-app-projects'
import { useSkillSettings } from './use-skill-settings'

/** The count on a project's Skills tab: the values not set of the skills its sessions get. */
export function useMissingSkillValues(cwd: string, project: ProjectSettings): number {
  return missingSkillValues(projectListedSkills(useSkillSettings(), cwd, useAppProjects()), project)
}

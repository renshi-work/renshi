import { skillInvocation } from '../../agents/shared'
import { QA_PROFILE_ID, allProfiles, isNoProfile, resolveProfile } from '../../../shared/profiles'
import { hasOwnSkill, SKILLS_PLUGIN } from '../../skills/shared'
import type { AgentProfile } from '../../../shared/core/profiles'
import type { Project, ProjectSettings } from '../../../shared/core/projects'
import type { CreateSessionOptions } from '../../../shared/core/sessions'
import type { AppSkill } from '../../skills/shared'
import type { ProjectScope } from '../../../shared/core/project-scope'
import type { ModelValue } from '../../agents/shared'

/** What the setup session reads of the settings. */
export interface SetupSettings {
  profiles: AgentProfile[]
  defaultProfile: string
  skills: AppSkill[]
  disabledSkills: string[]
  skillProjects?: Record<string, ProjectScope>
  projects: Record<string, ProjectSettings>
}

/**
 * The profile the setup session runs with: Renshi's settings tools and the skills come with any
 * profile, never with "No profile". The default one, else QA, else the first there is.
 */
export function setupProfile(settings: Pick<SetupSettings, 'profiles' | 'defaultProfile'>): string {
  const preferred = resolveProfile(settings, settings.defaultProfile)
  if (!isNoProfile(preferred)) return preferred.id
  const profiles = allProfiles(settings)
  return (profiles.find((p) => p.id === QA_PROFILE_ID) ?? profiles[0])?.id ?? preferred.id
}

/** Where a project is, as the user knows it: its folder (~ for home). */
export function projectLocation(project: Project, home?: string): string {
  return home && project.path.startsWith(home) ? `~${project.path.slice(home.length)}` : project.path
}

/**
 * The session the confirm step starts: "Set up ‹project›", in the default environment, its first
 * message calling the `set-up-project` skill (or asking in words when it is switched off).
 */
export function setupSessionRequest(project: Project, model: ModelValue, settings: SetupSettings): CreateSessionOptions {
  const skill = hasOwnSkill(settings, project.path, 'set-up-project')
  const ask = 'Set up this project in Renshi.'
  return {
    project: project.path,
    title: `Set up ${project.name}`,
    provider: model.provider,
    model: model.model,
    effort: model.effort,
    fast: model.fast,
    profile: setupProfile(settings),
    prompt: skill ? `${skillInvocation(model.provider, 'set-up-project', SKILLS_PLUGIN)} ${ask}` : ask,
    sentVia: 'setup_project_button'
  }
}

import { join } from 'node:path'
import { COMMAND_PREFIX, SKILLS_IN_BRIEFING, skillInvocation } from '../../agents/shared'
import type { ProviderId } from '../../../shared/core/agents'
import type { ContextSkill } from '../../../shared/core/context'
import { SKILLS_PLUGIN, projectSkills, renderSkill, skillFolder, type SkillSettings } from '../shared'

/** The app's skills a session in `project` gets, rendered with the project's values, as `provider` calls them. */
export function contextSkills(settings: SkillSettings, project: string, provider: ProviderId): ContextSkill[] {
  return projectSkills(settings, project).map((skill) => ({
    id: skill.id,
    name: skill.name,
    description: skill.description.trim(),
    invoke: skillInvocation(provider, skill.name, SKILLS_PLUGIN),
    missing: renderSkill(skill, settings.projects[project]).missing
  }))
}

/**
 * The briefing's "Project skills" section, for agents in `SKILLS_IN_BRIEFING`. Codex has no way to load skills from the
 * app's folder, so they are listed the way Codex lists its own (`dir` = the shared context folder's `skills/`). Claude
 * Code (a plugin), Copilot (`skills.directories`) and DeepSeek (its launch patch) load them themselves: empty for them.
 */
export function skillsBriefing(provider: ProviderId, skills: ContextSkill[], dir: string): string {
  if (!SKILLS_IN_BRIEFING[provider] || !skills.length) return ''
  return `\n# Project skills
The user has these skills for this project: their own, Renshi's, their ChatGPT account's and their apps'. A skill is a folder with a SKILL.md of instructions. When a request matches a skill's description, or the user mentions it as ${COMMAND_PREFIX[provider]}name, read its SKILL.md (and any file it points to) before acting, then follow it:
${skills.map((s) => `- ${s.name}: ${s.description} (${join(dir, skillFolder(s.name), 'SKILL.md')})`).join('\n')}
`
}

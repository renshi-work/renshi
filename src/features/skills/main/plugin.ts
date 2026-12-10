import { SKILLS_PLUGIN, projectSkills, skillMarkdown, type SkillSettings } from '../shared'

/** The skills plugin of a folder: its files, relative to the plugin's root, with forward slashes. */
export interface SkillsPlugin {
  /** `skills/<name>/SKILL.md` (the project's values filled in), a built-in skill's own files next to it, and the manifest. */
  files: Record<string, string>
  /** The project has skills: the plugin is loaded. */
  hasSkills: boolean
}

/**
 * The `renshi` Claude plugin (`/renshi:<skill>`) of the project's skills: each switched-on skill of the project as
 * `skills/<name>/SKILL.md`, a built-in skill's references beside it, and `.claude-plugin/plugin.json`. Core's
 * context.ts writes them in Renshi's data folder, outside the working folder, removing `skills/` first so removed ones
 * never linger.
 */
export function skillsPlugin(settings: SkillSettings, project: string): SkillsPlugin {
  const skills = projectSkills(settings, project)
  const files: Record<string, string> = {}
  for (const skill of skills) {
    files[`skills/${skill.name}/SKILL.md`] = skillMarkdown(skill, settings.projects[project])
    for (const [file, content] of Object.entries(skill.files ?? {})) files[`skills/${skill.name}/${file}`] = content
  }
  files['.claude-plugin/plugin.json'] = `${JSON.stringify({ name: SKILLS_PLUGIN, description: 'Skills managed in Renshi for this project' }, null, 2)}\n`
  return { files, hasSkills: skills.length > 0 }
}

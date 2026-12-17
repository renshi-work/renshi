import { SKILLS_PLUGIN, projectSkills, skillFolder, skillMarkdown, withServerNames, type SkillSettings } from '../shared'

/** The skills plugin of a folder: its files, relative to the plugin's root, with forward slashes. */
export interface SkillsPlugin {
  /** `skills/<folder>/SKILL.md` (the project's values filled in), the skill's own files next to it, and the manifest. */
  files: Record<string, string>
  /** The project has skills: the plugin is loaded. */
  hasSkills: boolean
}

/**
 * The `renshi` Claude plugin (`/renshi:<skill>`) of the project's skills: each switched-on skill of the project as
 * `skills/<folder>/SKILL.md`, the files it comes with beside it, and `.claude-plugin/plugin.json`. Core's
 * context.ts writes them in Renshi's data folder, outside the working folder, removing `skills/` first so removed ones
 * never linger. When an app brings some, `plain/skills/` holds them all again with the app's colon as a hyphen in the
 * file's `name` too, for the agents that do not take one (`PLAIN_SKILL_NAMES`).
 */
export function skillsPlugin(settings: SkillSettings, project: string): SkillsPlugin {
  const skills = projectSkills(settings, project)
  const files: Record<string, string> = {}
  const plain = skills.some((s) => s.name.includes(':'))
  for (const skill of skills) {
    const folder = skillFolder(skill.name)
    const write = (root: string, name: string) => {
      files[`${root}/${folder}/SKILL.md`] = skillMarkdown(skill, settings.projects[project], name)
      for (const [file, content] of Object.entries(skill.files ?? {})) files[`${root}/${folder}/${file}`] = withServerNames(content, skill.name)
    }
    write('skills', skill.name)
    if (plain) write('plain/skills', folder)
  }
  files['.claude-plugin/plugin.json'] = `${JSON.stringify({ name: SKILLS_PLUGIN, description: 'Skills managed in Renshi for this project' }, null, 2)}\n`
  return { files, hasSkills: skills.length > 0 }
}

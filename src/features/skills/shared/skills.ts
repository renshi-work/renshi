import { BUILTIN_SKILLS } from './builtin-skills'
import type { ProjectSettings } from '../../../shared/core/projects'
import type { AppSkill, SkillParameter, SkillSettings } from './types'

/** Name of the Claude plugin the app's skills are loaded as: `/renshi:<skill>`. */
export const SKILLS_PLUGIN = 'renshi'

/** A valid skill name: what SKILL.md's `name` and the skill's folder allow. */
export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** `{{name}}` in a skill's body. Dotted names (`{{env.X}}`) are not parameters. */
const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w-]*)\s*\}\}/g

/** A name typed by the user as a valid skill name: "Log in as admin" → "log-in-as-admin". */
export function skillSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

/** The placeholder names in a skill's body, in order of first use. */
export function skillPlaceholders(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]))]
}

/** Every placeholder of the body with its saved description and default, if any. */
export function skillParameters(skill: Pick<AppSkill, 'body' | 'parameters'>): SkillParameter[] {
  return skillPlaceholders(skill.body).map((name) => skill.parameters?.find((p) => p.name === name) ?? { name })
}

export function skillAppliesTo(skill: AppSkill, project: string): boolean {
  return !skill.projects?.length || skill.projects.includes(project)
}

/** Every skill: the user's, then the built-in ones no user skill of the same name replaces. */
export function allSkills(settings: Pick<SkillSettings, 'skills'>): AppSkill[] {
  const own = settings.skills ?? []
  return [...own, ...BUILTIN_SKILLS.filter((b) => !own.some((s) => s.name === b.name))]
}

/** The user skill with the built-in skill's name, which replaces it. */
export const replacingSkill = (settings: Pick<SkillSettings, 'skills'>, builtin: AppSkill) =>
  builtin.builtin ? settings.skills?.find((s) => s.name === builtin.name) : undefined

export const skillEnabled = (settings: Pick<SkillSettings, 'disabledSkills'>, skill: AppSkill) => !settings.disabledSkills?.includes(skill.id)

/** The skills a project's sessions get: switched on, and for every project or this one. */
export function projectSkills(settings: Pick<SkillSettings, 'skills' | 'disabledSkills'>, project: string): AppSkill[] {
  return allSkills(settings).filter((s) => SKILL_NAME.test(s.name) && skillEnabled(settings, s) && skillAppliesTo(s, project))
}

/** The body with the project's values (else the defaults) in place; placeholders without either are kept and listed. */
export function renderSkill(skill: AppSkill, project: ProjectSettings | undefined): { body: string; missing: string[] } {
  const values = project?.skillValues?.[skill.id] ?? {}
  const parameters = skillParameters(skill)
  const missing: string[] = []
  const valueOf = (name: string) => {
    const value = values[name]?.trim() ? values[name] : parameters.find((p) => p.name === name)?.default
    return value?.trim() ? value : undefined
  }
  for (const { name } of parameters) if (valueOf(name) === undefined) missing.push(name)
  // A function replacer inserts values verbatim (no `$&` expansion).
  const body = skill.body.replace(PLACEHOLDER, (match, name: string) => valueOf(name) ?? match)
  return { body, missing }
}

const yamlString = (text: string) => JSON.stringify(text.replace(/\s+/g, ' ').trim())

/** The SKILL.md written into a session. */
export function skillMarkdown(skill: AppSkill, project: ProjectSettings | undefined): string {
  const { body, missing } = renderSkill(skill, project)
  const note = missing.length
    ? `\n\n> Not set for this project: ${missing.map((m) => `{{${m}}}`).join(', ')}. Ask the user for these values before relying on them.\n`
    : '\n'
  return `---\nname: ${skill.name}\ndescription: ${yamlString(skill.description)}\n---\n\n${body.trim()}${note}`
}

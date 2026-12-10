import type { ProjectSettings } from '../../../shared/core/projects'
import { SKILL_NAME, allSkills, isBuiltinSkill, type AppSkill, type SkillSettings as Settings } from '../shared'

/** The skill library's rules (the `skill.*` settings actions, dispatched by `applySettingsAction`), for Settings → Skills and the agent's skill tools alike. */

/** Saves a user skill (new or edited). A user skill may take a built-in's name: it then replaces it. */
export function saveSkill(settings: Settings, skill: AppSkill): Partial<Settings> {
  if (isBuiltinSkill(skill.id)) throw new Error('Built-in skills are read-only: save a copy of it instead (same name to replace it).')
  const name = skill.name.trim()
  if (!SKILL_NAME.test(name)) throw new Error(`"${name}" is not a valid skill name: lowercase letters, digits and hyphens, e.g. "log-in-as-admin".`)
  const skills = settings.skills ?? []
  if (skills.some((s) => s.id !== skill.id && s.name === name)) throw new Error(`There is already a skill named "${name}".`)
  const { builtin: _builtin, projects, parameters, ...rest } = skill
  const clean: AppSkill = {
    ...rest,
    name,
    description: skill.description.trim(),
    ...(projects?.length && { projects: [...new Set(projects)] }),
    ...(parameters?.length && { parameters })
  }
  const exists = skills.some((s) => s.id === skill.id)
  return { skills: exists ? skills.map((s) => (s.id === skill.id ? clean : s)) : [...skills, clean] }
}

/** Deletes a user skill, with each project's values for its parameters and its "off" mark. */
export function deleteSkill(settings: Settings, id: string): Partial<Settings> {
  if (isBuiltinSkill(id)) throw new Error('Built-in skills cannot be deleted; switch them off instead.')
  const projects: Record<string, ProjectSettings> = {}
  for (const [path, project] of Object.entries(settings.projects)) {
    if (!project.skillValues?.[id]) projects[path] = project
    else {
      const { [id]: _, ...skillValues } = project.skillValues
      projects[path] = { ...project, skillValues: Object.keys(skillValues).length ? skillValues : undefined }
    }
  }
  return { skills: (settings.skills ?? []).filter((s) => s.id !== id), projects, disabledSkills: (settings.disabledSkills ?? []).filter((d) => d !== id) }
}

export function enableSkill(settings: Settings, id: string, enabled: boolean): Partial<Settings> {
  if (!allSkills(settings).some((s) => s.id === id) && !isBuiltinSkill(id)) throw new Error('No such skill.')
  const others = (settings.disabledSkills ?? []).filter((d) => d !== id)
  return { disabledSkills: enabled ? others : [...others, id] }
}

/** A project's values for a skill's `{{placeholders}}`; an empty value falls back to the parameter's default. */
export function skillValues(settings: Settings, id: string, project: string, values: Record<string, string>): Partial<Settings> {
  if (!allSkills(settings).some((s) => s.id === id)) throw new Error('No such skill.')
  const own = settings.projects[project] ?? {}
  const merged = Object.fromEntries(Object.entries({ ...own.skillValues?.[id], ...values }).filter(([, v]) => v.trim()))
  const { [id]: _, ...others } = own.skillValues ?? {}
  const skillValuesNext = Object.keys(merged).length ? { ...others, [id]: merged } : others
  return { projects: { ...settings.projects, [project]: { ...own, skillValues: Object.keys(skillValuesNext).length ? skillValuesNext : undefined } } }
}

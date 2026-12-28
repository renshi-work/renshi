import type { ProjectSettings } from '../../../shared/core/projects'
import { isNoProject } from '../../../shared/core/no-project'
import { withAll, withProject, type ProjectScope } from '../../../shared/core/project-scope'
import { appSkillId, isAppSkillId, isBuiltinSkill, skillNameProblem, type AppSkill, type StoredSkills as Settings } from '../shared'

/** The skill library's rules (the `skill.*` settings actions, dispatched by `applySettingsAction`), for Settings → Skills and the agent's skill tools alike. */

/** A skill there is: the user's, a built-in one, or an app's, which the settings do not hold (`app:<holder>:<skill>`, its shape is all there is to check). */
const exists = (settings: Settings, id: string) => isBuiltinSkill(id) || isAppSkillId(id) || !!settings.skills?.some((s) => s.id === id)

/** A file beside SKILL.md: a relative path with forward slashes, its parts never `..` (they are written into the skill's folder). */
const SKILL_FILE = /^[^/\\:]+(\/[^/\\:]+)*$/

/**
 * Saves a user skill (new or edited). A user skill may take a built-in's or an app's name: it then replaces it. Its
 * projects stay as they are unless `projects` is given: a new one's (a copy takes the original's), or the agent's
 * "this" / "all" (All keeps the last selection). The screens change an existing one's with `skillScope` / `skillProject`.
 */
export function saveSkill(settings: Settings, skill: AppSkill, projects?: ProjectScope): Partial<Settings> {
  if (isBuiltinSkill(skill.id) || isAppSkillId(skill.id)) throw new Error('Built-in skills and apps’ skills are read-only: save a copy of it instead (same name to replace it).')
  const name = skill.name.trim()
  const skills = settings.skills ?? []
  const problem = skillNameProblem(skills, skill.id, name)
  if (problem) throw new Error(problem)
  const stray = Object.keys(skill.files ?? {}).find((path) => !SKILL_FILE.test(path) || path.split('/').some((part) => /^\.+$/.test(part)) || path === 'SKILL.md')
  if (stray !== undefined) throw new Error(`"${stray}" is not a file of a skill’s folder.`)
  const { builtin: _builtin, app: _app, parameters, files, ...rest } = skill
  const known = skills.some((s) => s.id === skill.id)
  const clean: AppSkill = {
    ...rest,
    name,
    description: skill.description.trim(),
    ...(parameters?.length && { parameters }),
    ...(files && Object.keys(files).length && { files })
  }
  return {
    skills: known ? skills.map((s) => (s.id === skill.id ? clean : s)) : [...skills, clean],
    ...(projects && { skillProjects: { ...settings.skillProjects, [skill.id]: savedScope(projects, settings.skillProjects?.[skill.id]) } })
  }
}

const savedScope = (scope: ProjectScope, before: ProjectScope | undefined): ProjectScope =>
  scope.all === true ? { all: true, projects: before?.projects ?? [] } : { all: false, projects: [...new Set(scope.projects.filter((p) => p && !isNoProject(p)))] }

/** Deletes a user skill, with each project's values for its parameters and its "off" mark. */
export function deleteSkill(settings: Settings, id: string): Partial<Settings> {
  if (isBuiltinSkill(id)) throw new Error('Built-in skills cannot be deleted; switch them off instead.')
  if (isAppSkillId(id)) throw new Error('An app’s skill goes with its app; switch it off instead.')
  const projects: Record<string, ProjectSettings> = {}
  for (const [path, project] of Object.entries(settings.projects)) {
    if (!project.skillValues?.[id]) projects[path] = project
    else {
      const { [id]: _, ...skillValues } = project.skillValues
      projects[path] = { ...project, skillValues: Object.keys(skillValues).length ? skillValues : undefined }
    }
  }
  const { [id]: _, ...skillProjects } = settings.skillProjects ?? {}
  return { skills: (settings.skills ?? []).filter((s) => s.id !== id), projects, disabledSkills: (settings.disabledSkills ?? []).filter((d) => d !== id), skillProjects }
}

/** A skill's All projects on or off; `current`: the projects there are (the selection's first time). */
export function skillScope(settings: Settings, id: string, all: boolean, current: string[]): Partial<Settings> {
  if (!exists(settings, id)) throw new Error('No such skill.')
  return { skillProjects: { ...settings.skillProjects, [id]: withAll(settings.skillProjects?.[id], all === true, current) } }
}

/** A skill in one project or not; off under All projects keeps it in every other one of `current`. */
export function skillProject(settings: Settings, id: string, project: string, on: boolean, current: string[]): Partial<Settings> {
  if (!exists(settings, id)) throw new Error('No such skill.')
  if (isNoProject(project)) throw new Error('No project gets the skills of All projects.')
  if (!project) throw new Error('Which project?')
  return { skillProjects: { ...settings.skillProjects, [id]: withProject(settings.skillProjects?.[id], project, on === true, current) } }
}

export function enableSkill(settings: Settings, id: string, enabled: boolean): Partial<Settings> {
  if (!exists(settings, id)) throw new Error('No such skill.')
  const others = (settings.disabledSkills ?? []).filter((d) => d !== id)
  return { disabledSkills: enabled ? others : [...others, id] }
}

/** A project's values for a skill's `{{placeholders}}`; an empty value falls back to the parameter's default. */
export function skillValues(settings: Settings, id: string, project: string, values: Record<string, string>): Partial<Settings> {
  if (!exists(settings, id)) throw new Error('No such skill.')
  const own = settings.projects[project] ?? {}
  const merged = Object.fromEntries(Object.entries({ ...own.skillValues?.[id], ...values }).filter(([, v]) => v.trim()))
  const { [id]: _, ...others } = own.skillValues ?? {}
  const skillValuesNext = Object.keys(merged).length ? { ...others, [id]: merged } : others
  return { projects: { ...settings.projects, [project]: { ...own, skillValues: Object.keys(skillValuesNext).length ? skillValuesNext : undefined } } }
}

/**
 * What the user chose for an app's skills (off, its projects, each project's values) goes with the app: to `to`, the installation made
 * from a preview, or away with the app that is gone.
 */
export function moveAppSkills(settings: Settings, from: string, to?: string): Partial<Settings> {
  const prefix = appSkillId(from, '')
  const moved = (id: string) => (id.startsWith(prefix) ? (to ? [appSkillId(to, id.slice(prefix.length))] : []) : [id])
  const ids = settings.disabledSkills ?? []
  const projects = Object.entries(settings.projects)
  const named = projects.some(([, p]) => Object.keys(p.skillValues ?? {}).some((id) => id.startsWith(prefix)))
  const scopes = Object.entries(settings.skillProjects ?? {})
  return {
    ...(ids.some((id) => id.startsWith(prefix)) && { disabledSkills: [...new Set(ids.flatMap(moved))] }),
    ...(scopes.some(([id]) => id.startsWith(prefix)) && { skillProjects: Object.fromEntries(scopes.flatMap(([id, scope]) => moved(id).map((next) => [next, scope]))) }),
    ...(named && {
      projects: Object.fromEntries(
        projects.map(([path, p]) => {
          const values = Object.fromEntries(Object.entries(p.skillValues ?? {}).flatMap(([id, v]) => moved(id).map((next) => [next, v])))
          return [path, { ...p, skillValues: Object.keys(values).length ? values : undefined }]
        })
      )
    })
  }
}

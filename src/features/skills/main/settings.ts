import type { ProjectSettings } from '../../../shared/core/projects'
import { appSkillId, isAppSkillId, isBuiltinSkill, isChatgptSkillId, skillNameProblem, type AppSkill, type StoredSkills as Settings } from '../shared'

/** The skill library's rules (the `skill.*` settings actions, dispatched by `applySettingsAction`), for Settings → Skills and the agent's skill tools alike. */

/**
 * A skill there is: the user's, a built-in one, or an app's or ChatGPT's, which the settings do not hold
 * (`app:<holder>:<skill>`, `chatgpt:<id>`: its shape is all there is to check).
 */
const exists = (settings: Settings, id: string) => isBuiltinSkill(id) || isAppSkillId(id) || isChatgptSkillId(id) || !!settings.skills?.some((s) => s.id === id)

const SKILL_FILE = /^[^/\\:]+(\/[^/\\:]+)*$/

/**
 * A file beside SKILL.md: a relative path with forward slashes, no colon, no part ending in `.` or a space (`.`, `..`,
 * and what Windows drops from a name: `SKILL.md.` is SKILL.md there), never SKILL.md in any case (macOS's and Windows'
 * disks would write `skill.md` over it). They are written into the skill's folder.
 */
export const isSkillFile = (path: string) => SKILL_FILE.test(path) && !path.split('/').some((part) => /[. ]$/.test(part)) && path.toLowerCase() !== 'skill.md'

/** A path as a disk that ignores case (and Unicode normalization, macOS's) sees it. */
const sameOnDisk = (path: string) => path.normalize('NFC').toLowerCase()

/** The paths, those that would land on an earlier one's file on such a disk left out. */
export function withoutCaseTwins(paths: readonly string[]): string[] {
  const seen = new Set<string>()
  return paths.filter((path) => {
    const key = sameOnDisk(path)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Saves a user skill (new or edited). A user skill may take a built-in's or an app's name: it then replaces it. */
export function saveSkill(settings: Settings, skill: AppSkill): Partial<Settings> {
  if (isBuiltinSkill(skill.id) || isAppSkillId(skill.id) || isChatgptSkillId(skill.id)) {
    throw new Error('Built-in skills and apps’ and ChatGPT’s skills are read-only: save a copy of it instead (same name to replace it).')
  }
  const name = skill.name.trim()
  const skills = settings.skills ?? []
  const problem = skillNameProblem(skills, skill.id, name)
  if (problem) throw new Error(problem)
  const stray = Object.keys(skill.files ?? {}).find((path) => !isSkillFile(path))
  if (stray !== undefined) throw new Error(`"${stray}" is not a file of a skill’s folder.`)
  const { builtin: _builtin, app: _app, chatgpt: _chatgpt, projects, parameters, files, ...rest } = skill
  const clean: AppSkill = {
    ...rest,
    name,
    description: skill.description.trim(),
    ...(projects?.length && { projects: [...new Set(projects)] }),
    ...(parameters?.length && { parameters }),
    ...(files && Object.keys(files).length && { files: Object.fromEntries(withoutCaseTwins(Object.keys(files)).map((path) => [path, files[path]!])) })
  }
  return { skills: skills.some((s) => s.id === skill.id) ? skills.map((s) => (s.id === skill.id ? clean : s)) : [...skills, clean] }
}

/** Deletes a user skill, with each project's values for its parameters and its "off" mark. */
export function deleteSkill(settings: Settings, id: string): Partial<Settings> {
  if (isBuiltinSkill(id)) throw new Error('Built-in skills cannot be deleted; switch them off instead.')
  if (isAppSkillId(id)) throw new Error('An app’s skill goes with its app; switch it off instead.')
  if (isChatgptSkillId(id)) throw new Error('A ChatGPT skill is deleted in ChatGPT; switch it off here instead.')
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
 * What the user chose for an app's skills (off, each project's values) goes with the app: to `to`, the installation made
 * from a preview, or away with the app that is gone.
 */
export function moveAppSkills(settings: Settings, from: string, to?: string): Partial<Settings> {
  const prefix = appSkillId(from, '')
  const moved = (id: string) => (id.startsWith(prefix) ? (to ? [appSkillId(to, id.slice(prefix.length))] : []) : [id])
  const ids = settings.disabledSkills ?? []
  const projects = Object.entries(settings.projects)
  const named = projects.some(([, p]) => Object.keys(p.skillValues ?? {}).some((id) => id.startsWith(prefix)))
  return {
    ...(ids.some((id) => id.startsWith(prefix)) && { disabledSkills: [...new Set(ids.flatMap(moved))] }),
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

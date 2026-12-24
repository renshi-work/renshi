import type { ProjectSettings } from '../../../shared/core/projects'
import { allSkills, replacedSkill, skillAppliesTo, skillEnabled, skillParameters, type AppSkill, type SkillSettings } from '../shared'

/** A skill in a list: the user's copy of a built-in or app skill stands where that one was. */
export interface ListedSkill {
  skill: AppSkill
  on: boolean
  /** The built-in or app skill it is a copy of, which it replaces. */
  replaces?: AppSkill
}

export interface SkillFilters {
  query: string
  /** `yours`, `builtin`, or an app's installation id. */
  sources: string[]
  states: string[]
}

export const NO_SKILL_FILTERS: SkillFilters = { query: '', sources: [], states: [] }

export const SKILL_FILTERS = ['sources', 'states'] as const
export type SkillFilterKey = (typeof SKILL_FILTERS)[number]
export const SKILL_FILTER_LABELS: Record<SkillFilterKey, string> = { sources: 'Source', states: 'State' }

/** A choice of a filter, with how many skills it would keep among those the other filter and the search leave. */
export interface SkillFilterOption {
  value: string
  label: string
  count: number
}

const YOURS = 'yours'
const BUILT_IN = 'builtin'

const valueOf: Record<SkillFilterKey, (listed: ListedSkill) => string> = {
  sources: ({ skill }) => (skill.app ? skill.app.id : skill.builtin ? BUILT_IN : YOURS),
  states: ({ on }) => (on ? 'on' : 'off')
}

/** Every skill there is, by name. */
export function listedSkills(settings: SkillSettings): ListedSkill[] {
  return allSkills(settings)
    .map((skill) => ({ skill, on: skillEnabled(settings, skill), replaces: replacedSkill(settings, skill) }))
    .sort((a, b) => a.skill.name.localeCompare(b.skill.name))
}

/** The skills the search and the filters keep; `except`, a filter left out of it. */
export function filterSkills<L extends ListedSkill>(list: L[], filters: SkillFilters, except?: SkillFilterKey): L[] {
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((listed) => {
    const { name, description, app } = listed.skill
    const text = `${name} ${description} ${app?.name ?? ''}`.toLowerCase()
    return words.every((word) => text.includes(word)) && SKILL_FILTERS.every((key) => key === except || !filters[key].length || filters[key].includes(valueOf[key](listed)))
  })
}

/** What each filter offers: the user's, Renshi's, then each app that brings skills, in the order they came; on or off. */
export function skillFilterOptions(list: ListedSkill[], filters: SkillFilters, settings: Pick<SkillSettings, 'appSkills'>): Record<SkillFilterKey, SkillFilterOption[]> {
  const apps = new Map(settings.appSkills.flatMap(({ app }) => (app ? [[app.id, app.name]] : [])))
  const choices: Record<SkillFilterKey, [string, string][]> = {
    sources: [[YOURS, 'Yours'], [BUILT_IN, 'Built-in'], ...apps],
    states: [['on', 'On'], ['off', 'Off']]
  }
  const options = (key: SkillFilterKey) => {
    const kept = filterSkills(list, filters, key)
    return choices[key].map(([value, label]) => ({ value, label, count: kept.filter((listed) => valueOf[key](listed) === value).length }))
  }
  return { sources: options('sources'), states: options('states') }
}

/** Nothing but the user's own asked for, and there is none: the page says what a skill is for. */
export const onlyYours = (filters: SkillFilters) => !filters.query.trim() && !filters.states.length && filters.sources.join() === YOURS

/** A skill on a project's Skills tab: `on` is "in this project", `enabled` its own switch (off: off everywhere). */
export interface ProjectListedSkill extends ListedSkill {
  enabled: boolean
}

/**
 * A project's Skills tab: every skill of Settings → Skills, in its order, an app's only when its app is in the project
 * (`appProjects`, by installation id: unknown until read, then every one). The On / Off filter reads "in this project".
 */
export function projectListedSkills(settings: SkillSettings, project: string, appProjects: Record<string, string[]> | undefined): ProjectListedSkill[] {
  return listedSkills(settings)
    .filter(({ skill }) => !skill.app || !appProjects?.[skill.app.id] || appProjects[skill.app.id].includes(project))
    .map((listed) => ({ ...listed, enabled: listed.on, on: listed.on && skillAppliesTo(settings, listed.skill, project) }))
}

/** A skill's placeholders a project gives no value for, and that have no default. */
export const unsetParameters = (skill: AppSkill, project: ProjectSettings | undefined): string[] =>
  skillParameters(skill)
    .filter((p) => !project?.skillValues?.[skill.id]?.[p.name]?.trim() && !p.default?.trim())
    .map((p) => p.name)

/** The values not set of the skills a project's sessions get: the count on its Skills tab. */
export const missingSkillValues = (list: ProjectListedSkill[], project: ProjectSettings | undefined): number =>
  list.filter((l) => l.on).reduce((count, { skill }) => count + unsetParameters(skill, project).length, 0)

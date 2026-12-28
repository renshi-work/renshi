import { allSkills, replacedSkill, skillEnabled, type AppSkill, type SkillSettings } from '../shared'

/** A skill in a list: the user's copy of a built-in or app skill stands where that one was. */
export interface ListedSkill {
  skill: AppSkill
  on: boolean
  /** The built-in or app skill it is a copy of, which it replaces. */
  replaces?: AppSkill
}

export interface SkillFilters {
  query: string
  /** `yours`, `builtin`, `chatgpt`, or an app's installation id. */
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
const CHATGPT = 'chatgpt'

const valueOf: Record<SkillFilterKey, (listed: ListedSkill) => string> = {
  sources: ({ skill }) => (skill.app ? skill.app.id : skill.chatgpt ? CHATGPT : skill.builtin ? BUILT_IN : YOURS),
  states: ({ on }) => (on ? 'on' : 'off')
}

/** Every skill there is, by name. */
export function listedSkills(settings: SkillSettings): ListedSkill[] {
  return allSkills(settings)
    .map((skill) => ({ skill, on: skillEnabled(settings, skill), replaces: replacedSkill(settings, skill) }))
    .sort((a, b) => a.skill.name.localeCompare(b.skill.name))
}

/** The skills the search (name, description, whose: an app, ChatGPT) and the filters keep; `except`, a filter left out of it. */
export function filterSkills(list: ListedSkill[], filters: SkillFilters, except?: SkillFilterKey): ListedSkill[] {
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((listed) => {
    const { name, description, app, chatgpt } = listed.skill
    const text = `${name} ${description} ${app?.name ?? (chatgpt ? 'ChatGPT' : '')}`.toLowerCase()
    return words.every((word) => text.includes(word)) && SKILL_FILTERS.every((key) => key === except || !filters[key].length || filters[key].includes(valueOf[key](listed)))
  })
}

/**
 * What each filter offers: the user's, Renshi's, ChatGPT's, then each app that brings skills, in the order they came; on
 * or off. ChatGPT is offered while it has skills or `chatgpt` (Codex signed in with ChatGPT), with 0 if it has none.
 */
export function skillFilterOptions(
  list: ListedSkill[],
  filters: SkillFilters,
  settings: Pick<SkillSettings, 'appSkills' | 'chatgptSkills'>,
  chatgpt = false
): Record<SkillFilterKey, SkillFilterOption[]> {
  const apps = new Map(settings.appSkills.flatMap(({ app }) => (app ? [[app.id, app.name]] : [])))
  const choices: Record<SkillFilterKey, [string, string][]> = {
    sources: [[YOURS, 'Yours'], [BUILT_IN, 'Built-in'], ...(chatgpt || settings.chatgptSkills.length ? [[CHATGPT, 'ChatGPT'] as [string, string]] : []), ...apps],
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

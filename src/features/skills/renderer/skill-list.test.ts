import { describe, expect, it } from 'vitest'
import { BUILTIN_SKILLS, type AppSkill, type SkillSettings } from '../shared'
import { NO_SKILL_FILTERS, filterSkills, listedSkills, missingSkillValues, onlyYours, projectListedSkills, skillFilterOptions } from './skill-list'

const brought = (id: string, app: string, name: string): AppSkill => ({ id: `app:${id}:${name.split(':')[1]}`, name, description: `Use it for ${name}.`, body: 'b', app: { id, name: app } })
const copy: AppSkill = { id: 'copy', name: 'testing:set-up', description: 'Mine', body: 'b' }
const settings: SkillSettings = {
  skills: [copy, { id: 'own', name: 'sign-in', description: 'Sign in to the shop', body: 'b' }],
  disabledSkills: ['app:r:write-notes', BUILTIN_SKILLS[0]!.id],
  projects: {},
  appSkills: [brought('t', 'Testing', 'testing:set-up'), brought('t', 'Testing', 'testing:write-tests'), brought('r', 'Release desk', 'release-desk:write-notes')]
}
const list = listedSkills(settings)
const names = (found: typeof list) => found.map((l) => l.skill.name)

describe('Settings → Skills', () => {
  it("is one list by name, the user's copy standing where the app's skill was", () => {
    expect(names(list)).toEqual([...BUILTIN_SKILLS.map((s) => s.name), 'release-desk:write-notes', 'sign-in', 'testing:set-up', 'testing:write-tests'].sort((a, b) => a.localeCompare(b)))
    expect(list.find((l) => l.skill.id === 'copy')?.replaces?.app?.name).toBe('Testing')
    expect(list.find((l) => l.skill.name === 'release-desk:write-notes')?.on).toBe(false)
  })

  it('searches the name, the description and the app, and filters by source and state', () => {
    expect(names(filterSkills(list, { ...NO_SKILL_FILTERS, query: 'release notes' }))).toEqual(['release-desk:write-notes'])
    expect(names(filterSkills(list, { ...NO_SKILL_FILTERS, sources: ['yours'] }))).toEqual(['sign-in', 'testing:set-up'])
    expect(names(filterSkills(list, { ...NO_SKILL_FILTERS, sources: ['t', 'r'], states: ['on'] }))).toEqual(['testing:write-tests'])
    expect(filterSkills(list, { ...NO_SKILL_FILTERS, query: 'invoice' })).toEqual([])
  })

  it('counts what each choice would keep with the other filter and the search as they are', () => {
    const options = skillFilterOptions(list, { query: '', sources: ['r'], states: ['on'] }, settings)
    expect(options.states.map((o) => [o.label, o.count])).toEqual([['On', 0], ['Off', 1]])
    expect(options.sources.map((o) => [o.label, o.count])).toEqual([['Yours', 2], ['Built-in', BUILTIN_SKILLS.length - 1], ['Testing', 1], ['Release desk', 0]])
  })

  it("knows when only the user's own were asked for", () => {
    expect(onlyYours({ ...NO_SKILL_FILTERS, sources: ['yours'] })).toBe(true)
    expect(onlyYours({ ...NO_SKILL_FILTERS, sources: ['yours'], query: 'x' })).toBe(false)
    expect(onlyYours(NO_SKILL_FILTERS)).toBe(false)
  })
})

describe("a project's Skills tab", () => {
  const withValues: AppSkill = { id: 'vals', name: 'deploy', description: 'Deploy', body: '{{url}} {{user}} {{port}}', parameters: [{ name: 'port', default: '80' }] }
  const s: SkillSettings = { ...settings, skills: [...settings.skills, withValues], skillProjects: { own: { all: false, projects: ['/q'] }, vals: { all: false, projects: ['/p'] } } }

  it("lists every skill in Settings → Skills' order, an app's only where its app is, on meaning in this project", () => {
    const here = projectListedSkills(s, '/p', { t: ['/q'], r: ['/p'] })
    expect(names(here)).toEqual(names(listedSkills(s)).filter((n) => !n.startsWith('testing:write')))
    const own = here.find((l) => l.skill.id === 'own')!
    expect(own).toMatchObject({ on: false, enabled: true })
    const off = here.find((l) => l.skill.name === 'release-desk:write-notes')!
    expect(off).toMatchObject({ on: false, enabled: false })
    expect(names(projectListedSkills(s, '/p', undefined))).toContain('testing:write-tests')
  })

  it('counts the values not set of the skills on here', () => {
    const project = { skillValues: { vals: { user: 'ada' } } }
    expect(missingSkillValues(projectListedSkills(s, '/p', undefined), project)).toBe(1)
    expect(missingSkillValues(projectListedSkills(s, '/q', undefined), project)).toBe(0)
  })
})

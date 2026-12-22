import { describe, expect, it } from 'vitest'
import type { AppSkill, SkillSettings } from '../shared'
import { deleteSkill, enableSkill, moveAppSkills, saveSkill, skillProject, skillScope, skillValues } from './settings'

const skill = (over: Partial<AppSkill> = {}): AppSkill => ({ id: 'own', name: 'log-in', description: 'Log in', body: 'As {{user}}.', ...over })
const settings = (over: Partial<SkillSettings> = {}): SkillSettings => ({ skills: [], disabledSkills: [], projects: {}, appSkills: [], ...over })

describe('skill actions', () => {
  it('saves a new skill trimmed, without the built-in flag or empty lists', () => {
    const patch = saveSkill(settings(), skill({ name: ' log-in ', description: ' Log in ', builtin: true, parameters: [] }), { all: false, projects: ['/p', '/p'] })
    expect(patch.skills).toEqual([{ id: 'own', name: 'log-in', description: 'Log in', body: 'As {{user}}.' }])
    expect(patch.skillProjects).toEqual({ own: { all: false, projects: ['/p'] } })
  })

  it('keeps an edited skill’s projects unless given, and All keeps the last selection', () => {
    const s = settings({ skills: [skill()], skillProjects: { own: { all: false, projects: ['/p'] } } })
    expect(saveSkill(s, skill({ body: 'New.' })).skillProjects).toBeUndefined()
    expect(saveSkill(s, skill(), { all: true, projects: [] }).skillProjects).toEqual({ own: { all: true, projects: ['/p'] } })
  })

  it('replaces an edited skill in place', () => {
    const patch = saveSkill(settings({ skills: [skill(), skill({ id: 'b', name: 'b' })] }), skill({ body: 'New.' }))
    expect(patch.skills?.map((s) => s.body)).toEqual(['New.', 'As {{user}}.'])
  })

  it('refuses a built-in, a bad name and a taken name', () => {
    expect(() => saveSkill(settings(), skill({ id: 'builtin:write-skill' }))).toThrow(/read-only/)
    expect(() => saveSkill(settings(), skill({ name: 'Log In' }))).toThrow(/not a valid skill name/)
    expect(() => saveSkill(settings({ skills: [skill({ id: 'x' })] }), skill())).toThrow(/already a skill named "log-in"/)
  })

  it("saves a copy of an app's skill with its files, and refuses a file outside its folder", () => {
    const files = { 'references/a.md': 'A' }
    const copy = skill({ name: 'testing:set-up', app: { id: 'i1', name: 'Testing' }, files })
    expect(saveSkill(settings(), copy).skills).toEqual([{ id: 'own', name: 'testing:set-up', description: 'Log in', body: 'As {{user}}.', files }])
    for (const path of ['../a.md', '/etc/a', 'a/../../b', 'a\\b', 'SKILL.md', 'c:x']) expect(() => saveSkill(settings(), { ...copy, files: { [path]: 'x' } })).toThrow(/not a file of a skill/)
    expect(() => saveSkill(settings(), skill({ id: 'app:i1:set-up' }))).toThrow(/read-only/)
    expect(() => deleteSkill(settings(), 'app:i1:set-up')).toThrow(/goes with its app/)
  })

  it('refuses a name the agents would take for another skill', () => {
    expect(() => saveSkill(settings({ skills: [skill({ id: 'x', name: 'linear:globex-triage' })] }), skill({ name: 'linear-globex:triage' }))).toThrow(/would take/)
    expect(() => saveSkill(settings(), skill({ name: 'build:app' }))).toThrow(/would take "build:app" for build-app/)
    expect(() => saveSkill(settings(), skill({ name: 'a'.repeat(65) }))).toThrow(/at most 64/)
  })

  it("what the user chose for an app's skills follows its first Install, and goes with the app", () => {
    const s = settings({ disabledSkills: ['app:artifact:s:a:set-up', 'own'], projects: { '/p': { skillValues: { 'app:artifact:s:a:set-up': { url: 'x' } } }, '/q': { instructions: 'q' } } })
    const moved = moveAppSkills(s, 'artifact:s:a', 'i1')
    expect(moved.disabledSkills).toEqual(['app:i1:set-up', 'own'])
    expect(moved.projects?.['/p']?.skillValues).toEqual({ 'app:i1:set-up': { url: 'x' } })
    const gone = moveAppSkills({ ...s, ...moved }, 'i1')
    expect(gone.disabledSkills).toEqual(['own'])
    expect(gone.projects?.['/p']?.skillValues).toBeUndefined()
    expect(moveAppSkills(s, 'i2')).toEqual({})
  })

  it("an app's skill's projects follow its first Install, and go with the app", () => {
    const scope = { all: false, projects: ['/p'] }
    const s = settings({ skillProjects: { 'app:artifact:s:a:set-up': scope, own: scope } })
    const moved = moveAppSkills(s, 'artifact:s:a', 'i1')
    expect(moved.skillProjects).toEqual({ 'app:i1:set-up': scope, own: scope })
    expect(moveAppSkills({ ...s, ...moved }, 'i1').skillProjects).toEqual({ own: scope })
  })

  it('deletes a skill’s projects with it', () => {
    const s = settings({ skills: [skill()], skillProjects: { own: { all: false, projects: ['/p'] }, other: { all: true, projects: [] } } })
    expect(deleteSkill(s, 'own').skillProjects).toEqual({ other: { all: true, projects: [] } })
  })

  describe('a skill’s projects', () => {
    const current = ['/p', '/q', '/r']

    it('selects every project the first time, and brings the last selection back', () => {
      const first = skillScope(settings(), 'builtin:write-skill', false, current).skillProjects
      expect(first).toEqual({ 'builtin:write-skill': { all: false, projects: current } })
      const kept = settings({ skillProjects: { 'builtin:write-skill': { all: true, projects: ['/q'] } } })
      expect(skillScope(kept, 'builtin:write-skill', false, current).skillProjects?.['builtin:write-skill']).toEqual({ all: false, projects: ['/q'] })
    })

    it('off for one project under All keeps every other one, on adds it back', () => {
      const off = skillProject(settings(), 'app:i1:set-up', '/q', false, current).skillProjects
      expect(off).toEqual({ 'app:i1:set-up': { all: false, projects: ['/p', '/r'] } })
      expect(skillProject(settings({ skillProjects: off }), 'app:i1:set-up', '/q', true, current).skillProjects?.['app:i1:set-up']).toEqual({ all: false, projects: ['/p', '/r', '/q'] })
    })

    it('refuses an unknown skill, No project and no project', () => {
      expect(() => skillScope(settings(), 'nope', true, current)).toThrow(/No such skill/)
      expect(() => skillProject(settings(), 'nope', '/p', true, current)).toThrow(/No such skill/)
      expect(() => skillProject(settings(), 'builtin:write-skill', 'no-project', false, current)).toThrow(/No project/)
      expect(() => skillProject(settings(), 'builtin:write-skill', '', false, current)).toThrow(/Which project/)
    })
  })

  it("a user skill may take a built-in's name (it replaces it)", () => {
    expect(saveSkill(settings(), skill({ name: 'draft-test-cases' })).skills?.[0].name).toBe('draft-test-cases')
  })

  it('deleting drops its project values and its off mark; built-in ones cannot be deleted', () => {
    const s = settings({
      skills: [skill()],
      disabledSkills: ['own', 'other'],
      projects: { '/p': { skillValues: { own: { user: 'ada' } } }, '/q': { skillValues: { own: { user: 'x' }, other: { a: 'b' } } } }
    })
    const patch = deleteSkill(s, 'own')
    expect(patch.skills).toEqual([])
    expect(patch.disabledSkills).toEqual(['other'])
    expect(patch.projects).toEqual({ '/p': { skillValues: undefined }, '/q': { skillValues: { other: { a: 'b' } } } })
    expect(() => deleteSkill(s, 'builtin:write-skill')).toThrow(/switch them off/)
  })

  it('switches a skill (built-in ones too) off and on', () => {
    const off = enableSkill(settings({ skills: [skill()] }), 'builtin:build-app', false)
    expect(off.disabledSkills).toEqual(['builtin:build-app'])
    expect(enableSkill(settings({ disabledSkills: ['builtin:build-app'] }), 'builtin:build-app', true).disabledSkills).toEqual([])
    expect(enableSkill(settings(), 'app:i1:set-up', false).disabledSkills).toEqual(['app:i1:set-up'])
    expect(() => enableSkill(settings(), 'nope', true)).toThrow('No such skill.')
  })

  it("merges a project's values; an empty one goes back to the default", () => {
    const s = settings({ skills: [skill()], projects: { '/p': { instructions: 'keep', skillValues: { own: { user: 'ada', pass: 'x' } } } } })
    expect(skillValues(s, 'own', '/p', { pass: ' ', site: 'shop' }).projects?.['/p']).toEqual({ instructions: 'keep', skillValues: { own: { user: 'ada', site: 'shop' } } })
    expect(skillValues(s, 'own', '/p', { user: '', pass: '' }).projects?.['/p']).toEqual({ instructions: 'keep', skillValues: undefined })
    expect(() => skillValues(s, 'nope', '/p', {})).toThrow('No such skill.')
  })
})

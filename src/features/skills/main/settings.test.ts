import { describe, expect, it } from 'vitest'
import type { AppSkill, SkillSettings } from '../shared'
import { deleteSkill, enableSkill, saveSkill, skillValues } from './settings'

const skill = (over: Partial<AppSkill> = {}): AppSkill => ({ id: 'own', name: 'log-in', description: 'Log in', body: 'As {{user}}.', ...over })
const settings = (over: Partial<SkillSettings> = {}): SkillSettings => ({ skills: [], disabledSkills: [], projects: {}, ...over })

describe('skill actions', () => {
  it('saves a new skill trimmed, without the built-in flag or empty lists', () => {
    const patch = saveSkill(settings(), skill({ name: ' log-in ', description: ' Log in ', builtin: true, projects: ['/p', '/p'], parameters: [] }))
    expect(patch.skills).toEqual([{ id: 'own', name: 'log-in', description: 'Log in', body: 'As {{user}}.', projects: ['/p'] }])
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
    expect(() => enableSkill(settings(), 'nope', true)).toThrow('No such skill.')
  })

  it("merges a project's values; an empty one goes back to the default", () => {
    const s = settings({ skills: [skill()], projects: { '/p': { instructions: 'keep', skillValues: { own: { user: 'ada', pass: 'x' } } } } })
    expect(skillValues(s, 'own', '/p', { pass: ' ', site: 'shop' }).projects?.['/p']).toEqual({ instructions: 'keep', skillValues: { own: { user: 'ada', site: 'shop' } } })
    expect(skillValues(s, 'own', '/p', { user: '', pass: '' }).projects?.['/p']).toEqual({ instructions: 'keep', skillValues: undefined })
    expect(() => skillValues(s, 'nope', '/p', {})).toThrow('No such skill.')
  })
})

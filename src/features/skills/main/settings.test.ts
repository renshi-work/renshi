import { describe, expect, it } from 'vitest'
import type { AppSkill, SkillSettings } from '../shared'
import { deleteSkill, enableSkill, moveAppSkills, saveSkill, skillValues } from './settings'

const skill = (over: Partial<AppSkill> = {}): AppSkill => ({ id: 'own', name: 'log-in', description: 'Log in', body: 'As {{user}}.', ...over })
const settings = (over: Partial<SkillSettings> = {}): SkillSettings => ({ skills: [], disabledSkills: [], projects: {}, appSkills: [], chatgptSkills: [], ...over })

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

  it("saves a copy of an app's skill with its files, and refuses a file outside its folder", () => {
    const files = { 'references/a.md': 'A' }
    const copy = skill({ name: 'testing:set-up', app: { id: 'i1', name: 'Testing' }, files })
    expect(saveSkill(settings(), copy).skills).toEqual([{ id: 'own', name: 'testing:set-up', description: 'Log in', body: 'As {{user}}.', files }])
    for (const path of ['../a.md', '/etc/a', 'a/../../b', 'a\\b', 'SKILL.md', 'c:x', 'skill.md', 'Skill.MD', 'SKILL.md.', 'SKILL.md ', 'refs./a.md']) expect(() => saveSkill(settings(), { ...copy, files: { [path]: 'x' } })).toThrow(/not a file of a skill/)
    expect(() => saveSkill(settings(), skill({ id: 'app:i1:set-up' }))).toThrow(/read-only/)
    expect(() => deleteSkill(settings(), 'app:i1:set-up')).toThrow(/goes with its app/)
  })

  it('keeps one of two files that differ only by case (one file on macOS and Windows)', () => {
    const copy = skill({ files: { 'refs/A.md': 'first', 'refs/a.md': 'second', 'refs/b.md': 'b' } })
    expect(saveSkill(settings(), copy).skills?.[0]?.files).toEqual({ 'refs/A.md': 'first', 'refs/b.md': 'b' })
  })

  it("saves a copy of a ChatGPT skill without its mark; ChatGPT's own is switched off, never saved or deleted here", () => {
    const copy = skill({ name: 'odoo-guidelines', chatgpt: { id: 'hz_1', version: '2' }, files: { 'references/a.md': 'A' } })
    expect(saveSkill(settings(), copy).skills).toEqual([{ id: 'own', name: 'odoo-guidelines', description: 'Log in', body: 'As {{user}}.', files: { 'references/a.md': 'A' } }])
    expect(() => saveSkill(settings(), skill({ id: 'chatgpt:hz_1' }))).toThrow(/read-only/)
    expect(() => deleteSkill(settings(), 'chatgpt:hz_1')).toThrow(/deleted in ChatGPT/)
    expect(enableSkill(settings(), 'chatgpt:hz_1', false)).toEqual({ disabledSkills: ['chatgpt:hz_1'] })
    expect(skillValues(settings(), 'chatgpt:hz_1', '/p', { a: 'b' }).projects?.['/p']?.skillValues).toEqual({ 'chatgpt:hz_1': { a: 'b' } })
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

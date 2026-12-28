import { describe, expect, it } from 'vitest'
import type { AppSkill, SkillSettings } from '../shared'
import { contextSkills, skillsBriefing } from './briefing'
import { skillsPlugin } from './plugin'

const own: AppSkill = { id: 'own', name: 'log-in', description: 'Log in', body: 'As {{user}}.' }
const settings = (over: Partial<SkillSettings> = {}): SkillSettings => ({ skills: [own], disabledSkills: [], projects: {}, appSkills: [], chatgptSkills: [], ...over })
const allOff = (s: SkillSettings) => ({ ...s, disabledSkills: ['own', 'builtin:draft-test-cases', 'builtin:set-up-project', 'builtin:write-skill', 'builtin:create-routine', 'builtin:build-app'] })

describe('skillsPlugin', () => {
  it("writes each skill's SKILL.md with the project's values, built-in files beside it, and the manifest", () => {
    const plugin = skillsPlugin(settings({ projects: { '/p': { skillValues: { own: { user: 'ada' } } } } }), '/p')
    expect(plugin.hasSkills).toBe(true)
    expect(plugin.files['skills/log-in/SKILL.md']).toContain('As ada.')
    expect(plugin.files['skills/build-app/references/api.md']).toBeTypeOf('string')
    expect(JSON.parse(plugin.files['.claude-plugin/plugin.json'])).toEqual({ name: 'renshi', description: 'Skills managed in Renshi for this project' })
  })

  it('no built-in skill asks for a value: none is flagged missing, and their files go out as they are', () => {
    const builtIns = (s: SkillSettings) => ({ ...s, disabledSkills: ['own'] })
    const skills = contextSkills(builtIns(settings()), '/p', 'claude')
    expect(skills.length).toBeGreaterThan(0)
    expect(skills.filter((s) => s.missing.length)).toEqual([])
    const plugin = skillsPlugin(builtIns(settings()), '/p')
    for (const [path, text] of Object.entries(plugin.files)) expect(text, path).not.toContain('Not set for this project')
    // The references teach the app SDK's key placeholders, written as the app writes them: never filled in.
    expect(plugin.files['skills/build-app/references/api.md']).toContain("Authorization: '{{LINEAR_API_KEY}}'")
  })

  it('no skills: only the manifest, nothing to load', () => {
    const plugin = skillsPlugin(allOff(settings()), '/p')
    expect(plugin).toEqual({ hasSkills: false, files: { '.claude-plugin/plugin.json': expect.any(String) } })
  })
})

describe('the briefing', () => {
  it('lists the skills as the agent calls them, with missing values', () => {
    const [skill] = contextSkills(settings(), '/p', 'codex')
    expect(skill).toEqual({ id: 'own', name: 'log-in', description: 'Log in', invoke: '$log-in', missing: ['user'] })
    expect(contextSkills(settings(), '/p', 'claude')[0].invoke).toBe('/renshi:log-in')
  })

  it('a "Project skills" section for Codex only', () => {
    const skills = contextSkills(settings(), '/p', 'codex')
    expect(skillsBriefing('codex', skills, '/p/.context/skills')).toContain('- log-in: Log in (/p/.context/skills/log-in/SKILL.md)')
    expect(skillsBriefing('claude', skills, '/p/.context/skills')).toBe('')
    expect(skillsBriefing('codex', [], '/p/.context/skills')).toBe('')
  })
})

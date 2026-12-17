import { describe, expect, it } from 'vitest'
import { skillInvocation } from '../../agents/shared'
import { BUILTIN_SKILLS, isBuiltinSkill } from './builtin-skills'
import { SKILLS_PLUGIN, allSkills, projectSkills, renderSkill, replacingSkill, skillMarkdown, skillParameters, skillPlaceholders, skillSlug } from './skills'
import type { AppSkill, SkillSettings } from './types'

const skill = (over: Partial<AppSkill> = {}): AppSkill => ({ id: 'own', name: 'log-in', description: 'Log in', body: 'Sign in as {{user}}.', ...over })
const settings = (over: Partial<SkillSettings> = {}): SkillSettings => ({ skills: [], disabledSkills: [], projects: {}, ...over })
const builtin = (name: string) => BUILTIN_SKILLS.find((s) => s.name === name)!

describe('placeholders', () => {
  it('lists each {{name}} once, in order of first use, and not dotted names', () => {
    expect(skillPlaceholders('{{ a }} {{b}} {{a}} {{env.X}} {{c-d}}')).toEqual(['a', 'b', 'c-d'])
  })

  it('parameters carry their saved description and default', () => {
    const s = skill({ body: '{{user}} {{pass}}', parameters: [{ name: 'user', default: 'admin' }, { name: 'gone' }] })
    expect(skillParameters(s)).toEqual([{ name: 'user', default: 'admin' }, { name: 'pass' }])
  })

  it("fills the project's value, else the default, and lists what has neither", () => {
    const s = skill({ body: '{{user}} / {{pass}} / {{site}}', parameters: [{ name: 'site', default: 'https://shop.test' }] })
    const project = { skillValues: { own: { user: 'ada', pass: '  ' } } }
    expect(renderSkill(s, project)).toEqual({ body: 'ada / {{pass}} / https://shop.test', missing: ['pass'] })
  })

  it('inserts values verbatim ($& is not expanded)', () => {
    expect(renderSkill(skill(), { skillValues: { own: { user: '$& $1' } } }).body).toBe('Sign in as $& $1.')
  })

  it('SKILL.md has the front matter and flags missing values', () => {
    const md = skillMarkdown(skill({ description: 'Log in\n  as   someone' }), undefined)
    expect(md).toBe('---\nname: log-in\ndescription: "Log in as someone"\n---\n\nSign in as {{user}}.\n\n> Not set for this project: {{user}}. Ask the user for these values before relying on them.\n')
    expect(skillMarkdown(skill({ body: 'No values.' }), undefined).endsWith('No values.\n')).toBe(true)
  })

  it('slugs a typed name', () => {
    expect(skillSlug('  Log in as Admin! ')).toBe('log-in-as-admin')
  })
})

describe('the library', () => {
  it("lists the user's skills, then the built-in ones no user skill replaces", () => {
    const mine = skill({ id: 'mine', name: 'draft-test-cases' })
    const all = allSkills(settings({ skills: [mine] }))
    expect(all[0]).toBe(mine)
    expect(all.filter((s) => s.name === 'draft-test-cases')).toEqual([mine])
    expect(all).toHaveLength(BUILTIN_SKILLS.length)
    expect(replacingSkill(settings({ skills: [mine] }), builtin('draft-test-cases'))).toBe(mine)
    expect(replacingSkill(settings({ skills: [mine] }), builtin('write-skill'))).toBeUndefined()
  })

  it("a project's skills: switched on, for every project or this one, with a valid name", () => {
    const here = skill({ id: 'here', name: 'here', projects: ['/p'] })
    const there = skill({ id: 'there', name: 'there', projects: ['/q'] })
    const bad = skill({ id: 'bad', name: 'Not Valid' })
    const off = skill({ id: 'off', name: 'off' })
    const s = settings({ skills: [here, there, bad, off], disabledSkills: ['off', 'builtin:build-app'] })
    const names = projectSkills(s, '/p').map((x) => x.name)
    expect(names).toContain('here')
    expect(names).not.toContain('there')
    expect(names).not.toContain('Not Valid')
    expect(names).not.toContain('off')
    expect(names).not.toContain('build-app')
    expect(names).toContain('draft-test-cases')
  })

  it('built-in skills are known by id and carry their files (build-app with the shadcn references)', () => {
    expect(isBuiltinSkill('builtin:set-up-project')).toBe(true)
    expect(isBuiltinSkill('own')).toBe(false)
    const files = Object.keys(builtin('build-app').files ?? {})
    expect(files).toContain('references/api.md')
    expect(files).toContain('references/shadcn/rules/forms.md')
    expect(files).toContain('references/shadcn/LICENSE')
    // Every reference the skill and its files name is shipped with it.
    const text = [builtin('build-app').body, ...Object.entries(builtin('build-app').files ?? {}).filter(([name]) => !name.includes('shadcn')).map(([, file]) => file)].join('\n')
    for (const [, name] of text.matchAll(/`(?:references\/)?((?:page-)?[a-z]+\.md)`/g)) expect(files).toContain(`references/${name}`)
    expect(builtin('build-app').body.length).toBeGreaterThan(100)
    expect(isBuiltinSkill('builtin:create-routine')).toBe(true)
  })
})

describe('skillInvocation', () => {
  it('each agent calls the skill its own way', () => {
    expect(skillInvocation('claude', 'log-in', SKILLS_PLUGIN)).toBe('/renshi:log-in')
    expect(skillInvocation('codex', 'log-in', SKILLS_PLUGIN)).toBe('$log-in')
    expect(skillInvocation('copilot', 'log-in', SKILLS_PLUGIN)).toBe('/log-in')
  })
})

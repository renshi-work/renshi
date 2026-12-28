import { describe, expect, it } from 'vitest'
import { plainSkillNames, skillInvocation } from '../../agents/shared'
import { BUILTIN_SKILLS, isBuiltinSkill } from './builtin-skills'
import { SKILL_NAME, SKILLS_PLUGIN, allSkills, chatgptSkillId, isChatgptSkillId, isReadOnlySkill, replacedSkill, skillClash, skillClashReason, projectSkills, renderSkill, replacingSkill, skillMarkdown, skillParameters, skillPlaceholders, skillSlug } from './skills'
import type { AppSkill, SkillSettings } from './types'

const skill = (over: Partial<AppSkill> = {}): AppSkill => ({ id: 'own', name: 'log-in', description: 'Log in', body: 'Sign in as {{user}}.', ...over })
const settings = (over: Partial<SkillSettings> = {}): SkillSettings => ({ skills: [], disabledSkills: [], projects: {}, appSkills: [], chatgptSkills: [], ...over })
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

const brought = (app: string, name: string): AppSkill => {
  const [prefix, own] = name.split(':')
  return { id: `app:${prefix}:${own}`, name, description: 'd', body: 'b', app: { id: prefix!, name: app } }
}

describe('SKILL_NAME', () => {
  it("takes one app's short name before a colon, no more", () => {
    for (const name of ['log-in', 'testing:set-up', 'release-desk:triage-2']) expect(SKILL_NAME.test(name)).toBe(true)
    for (const name of ['a:b:c', ':set-up', 'testing:', 'Testing:set-up', 'testing: set-up', 'a--b']) expect(SKILL_NAME.test(name)).toBe(false)
  })
})

describe("the apps' skills", () => {
  const setUp = brought('Testing', 'testing:set-up')

  it("come after the user's and the built-in ones; the user's copy of one replaces it", () => {
    expect(allSkills(settings({ skills: [skill({ name: 'mine' })], appSkills: [setUp] })).map((s) => s.name)).toEqual(['mine', ...BUILTIN_SKILLS.map((s) => s.name), 'testing:set-up'])
    const copy = skill({ id: 'copy', name: 'testing:set-up' })
    const s = settings({ skills: [copy], appSkills: [setUp] })
    expect(allSkills(s).filter((x) => x.name === 'testing:set-up')).toEqual([copy])
    expect(replacingSkill(s, setUp)).toBe(copy)
    expect(replacedSkill(s, copy)).toBe(setUp)
    expect(skillClash(s, setUp)).toBeUndefined()
  })

  it("keep a ChatGPT skill's text as it is: no parameters, nothing filled; a copy of one has them", () => {
    const literal = skill({ id: chatgptSkillId('hz_1'), name: 'odoo-guidelines', chatgpt: { id: 'hz_1', version: '3' }, body: 'Write {{name}} in the template.', parameters: [{ name: 'name', default: 'x' }] })
    expect(skillParameters(literal)).toEqual([])
    expect(renderSkill(literal, { skillValues: { [literal.id]: { name: 'Ada' } } })).toEqual({ body: 'Write {{name}} in the template.', missing: [] })
    expect(skillMarkdown(literal, undefined)).not.toContain('Not set for this project')
    const { chatgpt: _, ...copy } = literal
    expect(skillParameters(copy).map((p) => p.name)).toEqual(['name'])
    expect(renderSkill(copy, undefined).body).toBe('Write x in the template.')
  })

  it('are switched off by their id', () => {
    const s = settings({ appSkills: [setUp], disabledSkills: ['app:testing:set-up'] })
    expect(projectSkills(s, '/p').some((x) => x.name === 'testing:set-up')).toBe(false)
  })

  it('of two with the same folder, the first keeps it and the other says why', () => {
    const [first, second] = [brought('Linear', 'linear:globex-triage'), brought('Linear Globex', 'linear-globex:triage')]
    const s = settings({ appSkills: [first, second] })
    expect(allSkills(s)).toContain(first)
    expect(allSkills(s)).not.toContain(second)
    expect(skillClashReason(s, second)).toBe("Left out: the agents would take it for Linear's linear:globex-triage, which was there first.")
    expect(skillClashReason(s, first)).toBeUndefined()
  })

  it("never take the folder of a built-in or a user's skill", () => {
    const app = brought('Build', 'build:app')
    expect(skillClash(settings({ appSkills: [app] }), app)?.id).toBe('builtin:build-app')
    const own = skill({ id: 'own', name: 'testing-set-up' })
    const s = settings({ skills: [own], appSkills: [setUp] })
    expect(skillClash(s, setUp)).toBe(own)
    expect(allSkills(s)).not.toContain(setUp)
  })

  it('name their servers as the agents know them, in a copy too', () => {
    const body = 'Use {{mcp.default}} and {{ mcp.testrail }}, as {{user}}.'
    expect(renderSkill(skill({ name: 'release-desk:triage', body }), undefined).body).toBe('Use release_desk and release_desk_testrail, as {{user}}.')
    expect(renderSkill(skill({ name: 'triage', body }), undefined).body).toContain('{{mcp.default}}')
  })
})

describe('plainSkillNames', () => {
  const names = ['testing:set-up', 'testing:set']
  it('writes a hyphen for the colon of a called skill, for the agents that take none', () => {
    expect(plainSkillNames('deepseek', '/testing:set-up basket, then "/testing:set".', names)).toBe('/testing-set-up basket, then "/testing-set".')
    expect(plainSkillNames('claude', '/renshi:testing:set-up', names)).toBe('/renshi:testing:set-up')
  })
  it('leaves everything else as it is', () => {
    const text = 'See https://x.test/testing:set-up, testing:set-up and /testing:set-up-more'
    expect(plainSkillNames('deepseek', text, names)).toBe(text)
  })
})

describe('skillInvocation', () => {
  it('each agent calls the skill its own way', () => {
    expect(skillInvocation('claude', 'log-in', SKILLS_PLUGIN)).toBe('/renshi:log-in')
    expect(skillInvocation('codex', 'log-in', SKILLS_PLUGIN)).toBe('$log-in')
    expect(skillInvocation('copilot', 'log-in', SKILLS_PLUGIN)).toBe('/log-in')
    expect(skillInvocation('claude', 'testing:set-up', SKILLS_PLUGIN)).toBe('/renshi:testing:set-up')
    expect(skillInvocation('codex', 'testing:set-up', SKILLS_PLUGIN)).toBe('$testing:set-up')
  })
})

describe("the ChatGPT account's skills", () => {
  const odoo = skill({ id: chatgptSkillId('hz_1'), name: 'odoo-guidelines', chatgpt: { id: 'hz_1', version: '3' } })
  const setUp = skill({ id: 'app:t:set-up', name: 'testing:set-up', app: { id: 't', name: 'Testing' } })

  it('have ids of their own, and are read-only', () => {
    expect(odoo.id).toBe('chatgpt:hz_1')
    expect(isChatgptSkillId(odoo.id)).toBe(true)
    expect(isChatgptSkillId('app:t:set-up')).toBe(false)
    expect(isReadOnlySkill(odoo)).toBe(true)
    expect(isReadOnlySkill(skill())).toBe(false)
  })

  it("come after the user's and the built-in ones, before the apps'", () => {
    const names = allSkills(settings({ skills: [skill({ name: 'mine' })], chatgptSkills: [odoo], appSkills: [setUp] })).map((s) => s.name)
    expect(names).toEqual(['mine', ...BUILTIN_SKILLS.map((s) => s.name), 'odoo-guidelines', 'testing:set-up'])
    // The window's settings may have none.
    expect(allSkills({ skills: [], appSkills: [setUp] }).map((s) => s.name)).toContain('testing:set-up')
  })

  it("are replaced by the user's skill of the same name", () => {
    const copy = skill({ id: 'copy', name: 'odoo-guidelines' })
    const s = settings({ skills: [copy], chatgptSkills: [odoo] })
    expect(allSkills(s).filter((x) => x.name === 'odoo-guidelines')).toEqual([copy])
    expect(replacingSkill(s, odoo)).toBe(copy)
    expect(replacedSkill(s, copy)).toBe(odoo)
    expect(skillClash(s, odoo)).toBeUndefined()
  })

  it("keep their folder from an app's, and lose it to a built-in's", () => {
    const app = skill({ id: 'app:o:guidelines', name: 'odoo:guidelines', app: { id: 'o', name: 'Odoo' } })
    const s = settings({ chatgptSkills: [odoo], appSkills: [app] })
    expect(allSkills(s)).not.toContain(app)
    expect(skillClashReason(s, app)).toBe("Left out: the agents would take it for ChatGPT's odoo-guidelines, which was there first.")
    const twin = skill({ id: chatgptSkillId('hz_2'), name: 'write-skill', chatgpt: { id: 'hz_2', version: '1' } })
    expect(skillClashReason(settings({ chatgptSkills: [twin] }), twin)).toBe("Left out: the agents would take it for Renshi's own write-skill, which was there first.")
  })

  it('are switched off by their id', () => {
    const s = settings({ chatgptSkills: [odoo], disabledSkills: ['chatgpt:hz_1'] })
    expect(projectSkills(s, '/p').some((x) => x.name === 'odoo-guidelines')).toBe(false)
    expect(projectSkills(settings({ chatgptSkills: [odoo] }), '/p')).toContain(odoo)
  })
})

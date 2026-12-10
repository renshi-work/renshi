import { describe, expect, it } from 'vitest'
import type { Settings } from './app-settings'
import type { EnvVar, ProjectSettings } from './core/projects'
import type { VariableSource } from './core/context'
import {
  declareVariable,
  importVariables,
  missingVariables,
  parseDotEnv,
  removeFromScope,
  renameVariable,
  resolveVariable,
  scopeChoiceLabel,
  scopeLabel,
  scopeVars,
  setVariableValue,
  variableSourceLabel,
  variableIdentity,
  variableTable
} from './variables'

/** One rule of the header comment of variables.ts per test, on a project with two environments. */

type Vars = Pick<Settings, 'env' | 'projects'>
const P = '/work/shop'

function settings(global: EnvVar[] = [], project: Partial<ProjectSettings> = {}): Vars {
  return {
    env: global,
    projects: {
      [P]: {
        env: [],
        environments: [
          { id: 'staging', name: 'Staging', env: [] },
          { id: 'prod', name: 'Production', env: [] }
        ],
        ...project
      }
    }
  }
}

const v = (key: string, value: string, more: Partial<EnvVar> = {}): EnvVar => ({ key, value, ...more })

describe('variables', () => {
  it('a session gets environment > project > global', () => {
    let s = settings([v('API_URL', 'https://global.test')])
    expect(resolveVariable(s, P, 'staging', 'API_URL')).toEqual({ value: 'https://global.test', from: 'global' })
    s = setVariableValue(s, P, 'project', 'API_URL', 'https://shared.test') as Vars
    expect(resolveVariable(s, P, 'staging', 'API_URL')).toEqual({ value: 'https://shared.test', from: 'project' })
    s = setVariableValue(s, P, 'env:staging', 'API_URL', 'https://staging.test') as Vars
    expect(resolveVariable(s, P, 'staging', 'API_URL')).toEqual({ value: 'https://staging.test', from: 'env:staging' })
    expect(resolveVariable(s, P, 'prod', 'API_URL')).toEqual({ value: 'https://shared.test', from: 'project' })
  })

  it('an empty value only declares the name and never hides a wider value', () => {
    let s = settings([v('TOKEN', 'abc')])
    s = declareVariable(s, P, 'env:staging', { key: 'TOKEN' }) as Vars
    expect(scopeVars(s, P, 'env:staging')).toEqual([expect.objectContaining({ key: 'TOKEN', value: '' })])
    expect(resolveVariable(s, P, 'staging', 'TOKEN')).toEqual({ value: 'abc', from: 'global' })
    // Declared with no value anywhere on the chain: needed and missing.
    const bare = declareVariable(settings(), P, 'project', { key: 'PASSWORD' }) as Vars
    expect(resolveVariable(bare, P, 'staging', 'PASSWORD')).toEqual({ missing: true })
    expect(missingVariables(bare, P, 'staging')).toEqual(['PASSWORD'])
    expect(resolveVariable(bare, P, 'staging', 'UNKNOWN')).toEqual({ missing: false })
  })

  it('a name secret at any scope is secret everywhere; description and secrecy follow the name', () => {
    let s = settings([v('USER', 'ana', { secret: false, description: 'Who signs in' })])
    s = setVariableValue(s, P, 'env:prod', 'USER', 'bob') as Vars
    expect(scopeVars(s, P, 'env:prod')[0]).toMatchObject({ secret: false, description: 'Who signs in' })
    s = declareVariable(s, P, 'project', { key: 'USER', secret: true }) as Vars
    expect(variableIdentity(s, P, 'USER').secret).toBe(true)
    expect(scopeVars(s, P, 'global')[0].secret).toBe(true)
    // An unknown name is secret until said otherwise.
    expect(variableIdentity(s, P, 'NEW').secret).toBe(true)
  })

  it('writes only the scopes that changed', () => {
    const s: Vars = { env: [], projects: {} }
    const next = setVariableValue(s, P, 'global', 'A', '1')
    expect(next).toEqual({ env: [v('A', '1', { description: undefined, secret: true })], projects: {} })
    // Removing what is not there writes nothing: no empty project entry, no synthesized environment saved.
    expect(removeFromScope(s, P, 'env:default', 'A')).toEqual({ env: [], projects: {} })
  })

  it('each grid cell state: set, inherited, missing, declared, empty', () => {
    let s = settings([v('BASE', 'g')], {
      env: [v('BASE', 'p'), v('DECLARED', '')],
      environments: [
        { id: 'staging', name: 'Staging', env: [v('BASE', 's')], httpSignIns: [{ id: 'h1', address: 'https://staging.test', username: 'HTTP_USER', password: 'HTTP_PASS' }] },
        { id: 'prod', name: 'Production', env: [] }
      ]
    })
    s = declareVariable(s, P, 'global', { key: 'ONLY_GLOBAL' }) as Vars
    const rows = Object.fromEntries(variableTable(s, P).map((r) => [r.key, r.cells]))
    expect(rows.BASE).toEqual({
      global: { state: 'set', value: 'g' },
      project: { state: 'set', value: 'p', overrides: 'global' },
      'env:staging': { state: 'set', value: 's', overrides: 'project' },
      'env:prod': { state: 'inherited', value: 'p', from: 'project' }
    })
    expect(rows.DECLARED).toMatchObject({ global: { state: 'empty' }, project: { state: 'declared' }, 'env:staging': { state: 'missing' } })
    expect(rows.ONLY_GLOBAL).toMatchObject({ global: { state: 'declared' }, project: { state: 'empty' } })
    // Used by Staging's HTTP sign-in and set nowhere: missing there only.
    expect(rows.HTTP_USER).toMatchObject({ 'env:staging': { state: 'missing' }, 'env:prod': { state: 'empty' } })
  })

  it('parses .env files', () => {
    const text = [
      '# comment',
      'export TOKEN=abc',
      'SINGLE=\'a # b\'',
      'DOUBLE="line one\\nline two \\"quoted\\""',
      'PLAIN=value # a comment',
      'HASH=a#b',
      'DUP=first\r',
      'DUP=second',
      'RENSHI_ROOT_PATH=/nope',
      'not a line',
      ''
    ].join('\n')
    expect(parseDotEnv(text)).toEqual([
      { key: 'TOKEN', value: 'abc' },
      { key: 'SINGLE', value: 'a # b' },
      { key: 'DOUBLE', value: 'line one\nline two "quoted"' },
      { key: 'PLAIN', value: 'value' },
      { key: 'HASH', value: 'a#b' },
      { key: 'DUP', value: 'second' }
    ])
  })

  it('imports new names as secrets unless told otherwise, and keeps an existing name as it is', () => {
    let s = settings([v('SHOWN', 'x', { secret: false })])
    s = importVariables(s, P, 'project', [
      { key: 'NEW', value: '1' },
      { key: 'OPEN', value: '2', secret: false },
      { key: 'SHOWN', value: '3' }
    ]) as Vars
    const vars = Object.fromEntries(scopeVars(s, P, 'project').map((e) => [e.key, e]))
    expect(vars.NEW).toMatchObject({ value: '1', secret: true })
    expect(vars.OPEN).toMatchObject({ value: '2', secret: false })
    expect(vars.SHOWN).toMatchObject({ value: '3', secret: false })
  })

  it('refuses a value or a declaration for an environment that no longer exists', () => {
    const s = settings()
    expect(() => setVariableValue(s, P, 'env:gone', 'A', '1')).toThrow('That environment no longer exists.')
    expect(() => declareVariable(s, P, 'env:gone', { key: 'A' })).toThrow('That environment no longer exists.')
    // The synthesized Default environment of a project without saved ones still takes values.
    const plain: Vars = { env: [], projects: {} }
    expect(scopeVars(setVariableValue(plain, P, 'env:default', 'A', '1') as Vars, P, 'env:default')).toEqual([expect.objectContaining({ key: 'A', value: '1' })])
  })

  it('renames everywhere in the project, sign-ins included, and refuses a name already there', () => {
    let s = settings([v('OLD', 'g')], {
      environments: [{ id: 'staging', name: 'Staging', env: [v('OLD', 's')], httpSignIns: [{ id: 'h2', address: 'https://x.test', username: 'OLD', password: 'PASS' }] }]
    })
    s = renameVariable(s, P, 'OLD', 'NEW') as Vars
    expect(scopeVars(s, P, 'global').map((e) => e.key)).toEqual(['NEW'])
    expect(scopeVars(s, P, 'env:staging').map((e) => e.key)).toEqual(['NEW'])
    expect(s.projects[P].environments?.[0].httpSignIns?.[0].username).toBe('NEW')
    s = setVariableValue(s, P, 'env:staging', 'OTHER', 'o') as Vars
    expect(() => renameVariable(s, P, 'NEW', 'OTHER')).toThrow('A variable named OTHER already exists.')
  })

  it('names each scope by what it covers, and an environment as one among choices', () => {
    const project = { environments: [{ id: 'default', name: 'Default' }, { id: 'qa', name: 'QA environment' }] }
    expect(scopeLabel('global', project)).toBe('All projects')
    expect(scopeLabel('project', project)).toBe('All environments')
    expect(scopeLabel('env:default', project)).toBe('Default')
    expect(scopeChoiceLabel('project', project)).toBe('All environments')
    expect(scopeChoiceLabel('global', project)).toBe('All projects')
    expect(scopeChoiceLabel('env:default', project)).toBe('Default environment')
    expect(scopeChoiceLabel('env:qa', project)).toBe('QA environment')
    expect(['app', 'global', 'project', 'environment'].map((s) => variableSourceLabel(s as VariableSource))).toEqual(['App', 'All projects', 'All environments', 'Environment'])
  })
})

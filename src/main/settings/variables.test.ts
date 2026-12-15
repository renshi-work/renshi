import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { Settings, SettingsAction } from '../../shared/app-settings'
import { scopeVars } from '../../shared/variables'

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0', isPackaged: false } }))
const { settingsPatch } = await import('./actions')

const P = '/work/acme'
const apply = (s: Settings, action: SettingsAction): Settings => ({ ...s, ...settingsPatch(s, action) })

function fixture(): Settings {
  const s = structuredClone(DEFAULT_SETTINGS)
  s.env = [{ key: 'SHARED_TOKEN', value: 'g', description: 'Every project', secret: true }]
  s.projects = {
    [P]: {
      env: [{ key: 'API_URL', value: 'https://api', secret: false }],
      environments: [
        { id: 'local', name: 'Local', env: [{ key: 'API_URL', value: 'http://localhost', secret: false }] },
        { id: 'staging', name: 'Staging' }
      ],
      defaultEnvironment: 'local'
    },
    '/work/other': { env: [{ key: 'SHARED_TOKEN', value: 'o', secret: true }] }
  }
  return s
}

describe('variable actions', () => {
  it('sets a value at an environment, and refuses an environment the project does not have', () => {
    const s = apply(fixture(), { type: 'variable.set', project: P, scope: 'env:staging', key: 'API_URL', value: 'https://staging' })
    expect(scopeVars(s, P, 'env:staging')).toEqual([{ key: 'API_URL', value: 'https://staging', secret: false }])
    expect(() => settingsPatch(fixture(), { type: 'variable.set', project: P, scope: 'env:nope', key: 'API_URL', value: 'x' })).toThrow('That environment no longer exists.')
  })

  it('refuses a new name the shells would not take, and the names Renshi sets', () => {
    expect(() => settingsPatch(fixture(), { type: 'variable.set', project: P, scope: 'project', key: '1BAD', value: 'x' })).toThrow('not a valid variable name')
    expect(() => settingsPatch(fixture(), { type: 'variable.set', project: P, scope: 'project', key: 'RENSHI_ENVIRONMENT', value: 'x' })).toThrow('set by Renshi')
  })

  it('declares with a value from the screens', () => {
    const s = apply(fixture(), { type: 'variable.declare', project: P, scope: 'project', variable: { key: 'ADMIN', description: 'Admin email', secret: false }, value: 'a@b.c' })
    expect(scopeVars(s, P, 'project').find((v) => v.key === 'ADMIN')).toEqual({ key: 'ADMIN', value: 'a@b.c', description: 'Admin email', secret: false })
  })

  it('renames in the project and describes the name in every project with everyProject', () => {
    const renamed = apply(fixture(), { type: 'variable.edit', project: P, key: 'API_URL', rename: 'BASE_URL', description: 'Where the API runs', secret: false })
    expect(scopeVars(renamed, P, 'project')[0]).toMatchObject({ key: 'BASE_URL', description: 'Where the API runs' })
    expect(scopeVars(renamed, P, 'env:local')[0]).toMatchObject({ key: 'BASE_URL', description: 'Where the API runs' })

    const everywhere = apply(fixture(), { type: 'variable.edit', project: '', key: 'SHARED_TOKEN', description: 'Token', secret: true, everyProject: true })
    expect(everywhere.env[0].description).toBe('Token')
    expect(everywhere.projects['/work/other'].env?.[0].description).toBe('Token')
  })

  it('refuses a rename onto a name the project already has', () => {
    expect(() => settingsPatch(fixture(), { type: 'variable.edit', project: P, key: 'API_URL', rename: 'SHARED_TOKEN' })).toThrow('already')
  })

  it('removes from one scope, and deletes from the project keeping the global value with keepGlobal', () => {
    const removed = apply(fixture(), { type: 'variable.remove', project: P, scope: 'env:local', key: 'API_URL' })
    expect(scopeVars(removed, P, 'env:local')).toEqual([])
    expect(scopeVars(removed, P, 'project')).toHaveLength(1)

    const withShared = apply(fixture(), { type: 'variable.set', project: P, scope: 'project', key: 'SHARED_TOKEN', value: 'p' })
    const kept = apply(withShared, { type: 'variable.delete', project: P, key: 'SHARED_TOKEN', keepGlobal: true })
    expect(kept.env).toEqual(fixture().env)
    expect(scopeVars(kept, P, 'project').map((v) => v.key)).toEqual(['API_URL'])
    expect(apply(withShared, { type: 'variable.delete', project: P, key: 'SHARED_TOKEN' }).env).toEqual([])
  })

  it('imports .env values at a scope, new names secret unless said otherwise', () => {
    const s = apply(fixture(), { type: 'variable.import', project: P, scope: 'env:staging', variables: [{ key: 'TOKEN', value: 't' }, { key: 'USER', value: 'u', secret: false }] })
    expect(scopeVars(s, P, 'env:staging')).toEqual([
      expect.objectContaining({ key: 'TOKEN', value: 't', secret: true }),
      expect.objectContaining({ key: 'USER', value: 'u', secret: false })
    ])
    expect(() => settingsPatch(fixture(), { type: 'variable.import', project: P, scope: 'env:gone', variables: [] })).toThrow('That environment no longer exists.')
  })

  it('a change computed in main keeps what another writer saved just before (no stale copy)', () => {
    const agentFirst = apply(fixture(), { type: 'environment.save', project: P, environment: { id: 'prod', name: 'Production' } })
    const after = apply(agentFirst, { type: 'variable.set', project: P, scope: 'project', key: 'API_URL', value: 'https://api2' })
    expect(after.projects[P].environments?.map((e) => e.name)).toEqual(['Local', 'Staging', 'Production'])
  })
})

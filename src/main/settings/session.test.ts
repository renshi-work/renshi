import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { LEGACY_NAMES } from '../../shared/core/legacy-names'
import { NO_PROJECT } from '../../shared/core/no-project'

const P = '/work/acme'
const OLD = LEGACY_NAMES.envPrefix
const settings = structuredClone(DEFAULT_SETTINGS)
settings.env = [{ key: 'GLOBAL_TOKEN', value: 'g', secret: false }]
settings.projects = {
  [P]: {
    env: [{ key: `${OLD}APP_URL`, value: 'set by the user', secret: false }],
    environments: [{ id: 'local', name: 'Local', url: 'http://localhost:3000' }],
    defaultEnvironment: 'local'
  }
}
vi.mock('./store', () => ({ getSettings: () => settings }))
const { agentEnv, sessionVariableList } = await import('./session')

describe('the app’s variables under their names from before the rename', () => {
  it('are in every process’s environment beside the current ones, a variable of the user’s own winning', () => {
    const env = agentEnv(P, 'local', '/work/acme-copy')
    expect(env).toMatchObject({
      RENSHI_ROOT_PATH: P,
      [`${OLD}ROOT_PATH`]: P,
      RENSHI_WORKSPACE_PATH: '/work/acme-copy',
      [`${OLD}WORKSPACE_PATH`]: '/work/acme-copy',
      RENSHI_ENVIRONMENT: 'Local',
      [`${OLD}ENVIRONMENT`]: 'Local',
      RENSHI_APP_URL: 'http://localhost:3000',
      [`${OLD}APP_URL`]: 'set by the user'
    })
  })

  it('are never listed (Variables grid, briefing)', () => {
    const keys = sessionVariableList(P, 'local', '/work/acme-copy').map((v) => v.key)
    expect(keys.filter((k) => k.startsWith(OLD))).toEqual([`${OLD}APP_URL`])
    expect(keys).toContain('RENSHI_ROOT_PATH')
  })
})

describe('a session in No project', () => {
  it('has its own folder as root path and only the variables of all projects', () => {
    const cwd = '/home/u/renshi/no-project/s1'
    const list = sessionVariableList(NO_PROJECT, undefined, cwd)
    expect(Object.fromEntries(list.map((v) => [v.key, v.value]))).toEqual({ GLOBAL_TOKEN: 'g', RENSHI_ROOT_PATH: cwd, RENSHI_WORKSPACE_PATH: cwd })
    expect(agentEnv(NO_PROJECT, undefined, cwd)).toMatchObject({ RENSHI_ROOT_PATH: cwd, GLOBAL_TOKEN: 'g' })
  })
})

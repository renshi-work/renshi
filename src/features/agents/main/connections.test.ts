import { describe, expect, it } from 'vitest'
import { DEFAULT_CONNECTIONS, type AgentSettings } from '../shared'
import { configureAgents, type AgentsHost } from './host'
import { connectionProblem, secretInUse } from './connections'

const secrets: Record<string, string> = {}
const unreadable: string[] = []
const settings: AgentSettings & { executables: object } = {
  defaultProvider: 'claude',
  agents: {} as AgentSettings['agents'],
  loadout: [],
  connections: structuredClone(DEFAULT_CONNECTIONS),
  executables: {}
}
configureAgents({
  settings: () => settings,
  onSettingsChange: () => {},
  secrets: { get: (id: string) => (unreadable.includes(id) ? undefined : secrets[id]), set: () => {}, ids: () => Object.keys(secrets), unreadable: () => unreadable },
  keysFolder: '/tmp/renshi-connections-test'
} as unknown as AgentsHost)

/** Claude on `method` with these values, these saved secrets and these of them unreadable (saved by vQA). */
function use(method: string, values: Record<string, string>, saved: Record<string, string> = {}, cannotRead: string[] = []) {
  settings.connections.claude = { method, values: { [method]: values }, models: {} }
  for (const key of Object.keys(secrets)) delete secrets[key]
  for (const [field, value] of Object.entries(saved)) secrets[`claude:${method}:${field}`] = value
  unreadable.splice(0, unreadable.length, ...cannotRead.map((field) => `claude:${method}:${field}`))
}

describe('an agent key saved by vQA that cannot be read', () => {
  it('asks for an optional key again rather than running without it', () => {
    use('bedrock', { region: 'eu-west-1' }, { apiKey: 'old' }, ['apiKey'])
    expect(connectionProblem('claude')).toBe('Enter the Bedrock API key again')
    use('gateway', { baseUrl: 'https://gw' }, { token: 'old' }, ['token'])
    expect(connectionProblem('claude')).toBe('Enter the Auth token again')
  })

  it('asks for a required key again too, and lets a readable or unset optional key be', () => {
    use('api-key', {}, { apiKey: 'old' }, ['apiKey'])
    expect(connectionProblem('claude')).toBe('Enter the Anthropic API key again')
    use('bedrock', { region: 'eu-west-1' }, { apiKey: 'new' })
    expect(connectionProblem('claude')).toBeUndefined()
    use('bedrock', { region: 'eu-west-1' })
    expect(connectionProblem('claude')).toBeUndefined()
  })

  it('counts only while it is a secret of the connection in use', () => {
    use('bedrock', { region: 'eu-west-1' })
    expect(secretInUse('claude:bedrock:apiKey')).toBe(true)
    expect(secretInUse('claude:api-key:apiKey')).toBe(false)
    expect(secretInUse('claude:bedrock:region')).toBe(false)
    expect(secretInUse('nobody:bedrock:apiKey')).toBe(false)
  })
})

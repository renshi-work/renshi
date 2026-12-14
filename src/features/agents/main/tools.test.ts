import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONNECTIONS, type AgentSettings } from '../shared'
import { agentModelsPatch } from './settings'
import { registerAgentTools, type AgentChange } from './tools'

/** The agents' tools of the `settings` server, called as an agent calls them, on a fake host that checks each action as core's writer does. */
async function harness(settings: AgentSettings) {
  const writes: AgentChange[] = []
  const write = vi.fn(async (change: AgentChange) => {
    if (change.action.type === 'agent-models') agentModelsPatch(settings as Parameters<typeof agentModelsPatch>[0], change.action.provider, change.action.method, change.action.models)
    writes.push(change)
  })
  const server = new McpServer({ name: 'settings', version: '0' })
  registerAgentTools(server, { settings: () => settings, write })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const call = async (args: Record<string, unknown>) => {
    const result = (await client.callTool({ name: 'set_agent_models', arguments: args })) as { content: Array<{ text?: string }>; isError?: boolean }
    return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: !!result.isError }
  }
  return { call, writes }
}

const withCodex = (method: string) => ({ connections: { ...DEFAULT_CONNECTIONS, codex: { ...DEFAULT_CONNECTIONS.codex, method } } }) as unknown as AgentSettings

describe('set_agent_models', () => {
  it("writes the list for the agent's current connection by default, as an app-wide change", async () => {
    const h = await harness(withCodex('azure'))
    const { text, isError } = await h.call({ agent: 'codex', models: [' gpt-5.2 ', 'o4-mini', 'gpt-5.2'] })
    expect(isError).toBe(false)
    expect(h.writes).toEqual([
      expect.objectContaining({ tool: 'set_agent_models', scope: 'app', action: { type: 'agent-models', provider: 'codex', method: 'azure', models: ['gpt-5.2', 'o4-mini'] } })
    ])
    expect(h.writes[0].change).toContain('gpt-5.2, o4-mini')
    expect(text).toContain('renshi://settings/')
  })

  it('uses the connection named', async () => {
    const h = await harness(withCodex('azure'))
    await h.call({ agent: 'codex', models: ['llama3'], method: 'ollama' })
    expect(h.writes[0].action).toMatchObject({ method: 'ollama', models: ['llama3'] })
  })

  it('says an empty list clears it', async () => {
    const h = await harness(withCodex('openrouter'))
    await h.call({ agent: 'codex', models: [] })
    expect(h.writes[0].change).toContain('cleared (any model id goes)')
  })

  it("gives back the action's error for a connection that takes no list of its own", async () => {
    const h = await harness(withCodex('account'))
    const { text, isError } = await h.call({ agent: 'codex', models: ['gpt-5.2'] })
    expect(isError).toBe(true)
    expect(text).toContain('takes no list of its own models')
    expect(h.writes).toEqual([])
  })
})

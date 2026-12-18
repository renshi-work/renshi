import { describe, expect, it, vi } from 'vitest'
import type { SessionEvent } from '@microsoft/copilot-sdk'

// Only the pure parts run: no agent process is started.
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', isPackaged: false }, clipboard: {}, nativeImage: {} }))

const { claudeDelta, claudeQuietOptions, codexQuietConfig, codexQuietThread, copilotDelta, copilotQuietSession, QUIET_ASKERS } = await import('./quiet-turn')

describe('the quiet askers', () => {
  it('has one per agent, none for DeepSeek', () => {
    expect(Object.keys(QUIET_ASKERS).sort()).toEqual(['claude', 'codex', 'copilot', 'deepseek'])
    expect(QUIET_ASKERS.deepseek).toBeNull()
  })

  it('asks Claude Code for one turn, without tools, thinking, settings or a saved session', () => {
    const options = claudeQuietOptions({ system: 'Name it.', model: 'claude-haiku-5-5' })
    expect(options).toMatchObject({
      model: 'claude-haiku-5-5',
      systemPrompt: 'Name it.',
      tools: [],
      maxTurns: 1,
      thinking: { type: 'disabled' },
      persistSession: false,
      settingSources: [],
      strictMcpConfig: true
    })
    expect(options.includePartialMessages).toBeUndefined()
    expect(options.effort).toBeUndefined()
    expect(claudeQuietOptions({ system: '', model: 'claude-opus-5-5', effort: 'low', stream: true })).toMatchObject({ effort: 'low', includePartialMessages: true })
  })

  it('runs Codex read-only, never asking, without web search or the user’s MCP servers', () => {
    expect(codexQuietThread('gpt-6-luna', 'low')).toMatchObject({
      model: 'gpt-6-luna',
      modelReasoningEffort: 'low',
      sandboxMode: 'read-only',
      approvalPolicy: 'never',
      webSearchMode: 'disabled',
      skipGitRepoCheck: true
    })
    // Never Fast, whatever the user's config.toml says.
    expect(codexQuietConfig({ env: {} })).toEqual({ features: { fast_mode: false }, mcp_servers: {} })
    const provider = { model_provider: 'renshi_ollama', model_providers: { renshi_ollama: { name: 'Ollama' } } }
    expect(codexQuietConfig({ config: provider, env: {} })).toEqual({ ...provider, features: { fast_mode: false }, mcp_servers: {} })
  })

  it('gives Copilot no tools, no discovery or memory, and refuses every permission', async () => {
    const options = copilotQuietSession({ system: 'Name it.', model: 'claude-haiku-4.5' })
    expect(options).toMatchObject({
      model: 'claude-haiku-4.5',
      enableConfigDiscovery: false,
      systemMessage: { mode: 'replace', content: 'Name it.' },
      tools: { availableTools: [] },
      instructions: { skipCustomInstructions: true },
      state: { infiniteSessions: { enabled: false }, memory: { enabled: false } }
    })
    expect(options.inference).toBeUndefined()
    expect(copilotQuietSession({ system: '', model: 'gpt-6', effort: 'low' }).inference).toEqual({ reasoningEffort: 'low' })
    const decide = options.permissions?.onRequest as unknown as () => Promise<{ kind: string }>
    expect((await decide()).kind).toBe('reject')
  })
})

describe('streamed text', () => {
  it("takes Claude Code's text deltas of the main answer only", () => {
    const delta = (text: string, parent: string | null = null) => ({
      type: 'stream_event',
      parent_tool_use_id: parent,
      event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
    })
    expect(claudeDelta(delta('Hel'))).toBe('Hel')
    expect(claudeDelta(delta('sub', 'toolu_1'))).toBe('')
    expect(claudeDelta({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } } })).toBe('')
    expect(claudeDelta({ type: 'assistant' })).toBe('')
  })

  it("takes Copilot's message deltas, not a subagent's or its reasoning", () => {
    const event = (type: string, data: object, agentId?: string) => ({ type, data, ...(agentId && { agentId }) }) as unknown as SessionEvent
    expect(copilotDelta(event('assistant.message_delta', { deltaContent: 'Hi', messageId: 'm' }))).toBe('Hi')
    expect(copilotDelta(event('assistant.message_delta', { deltaContent: 'x', messageId: 'm' }, 'sub'))).toBe('')
    expect(copilotDelta(event('assistant.reasoning_delta', { deltaContent: 'hm', reasoningId: 'r' }))).toBe('')
  })
})

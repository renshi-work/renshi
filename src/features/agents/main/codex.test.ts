import { describe, expect, it, vi } from 'vitest'

// Only the pure parts run: no Codex process is started.
vi.mock('@openai/codex-sdk', () => ({ Codex: class {} }))

const { CodexRunner, accountCatalog, codexConfig, codexModelChoice, codexSandbox } = await import('./codex')
const { fakeRunnerHost } = await import('./test-host')

describe('codexConfig', () => {
  it('keeps the session’s variables in the shell but never the keys Renshi gives Codex for its own model', () => {
    const config = codexConfig({ env: {} }, {})
    expect(config.shell_environment_policy).toEqual({
      ignore_default_excludes: true,
      exclude: ['CODEX_API_KEY', 'RENSHI_MODEL_PROVIDER_API_KEY', 'RENSHI_MCP_TOKEN']
    })
  })

  it('keeps the connection’s provider and leaves an empty server table out', () => {
    const connection = { config: { model_provider: 'renshi_groq', model_providers: { renshi_groq: { env_key: 'RENSHI_MODEL_PROVIDER_API_KEY' } } }, env: {} }
    const config = codexConfig(connection, {})
    expect(config.model_provider).toBe('renshi_groq')
    expect(config).not.toHaveProperty('mcp_servers')
    expect(codexConfig(connection, { qa: { url: 'http://x', default_tools_approval_mode: 'approve', bearer_token_env_var: 'RENSHI_MCP_TOKEN' } })).toHaveProperty('mcp_servers.qa.url', 'http://x')
  })

  it('turns OpenAI’s own browser and computer-use plugins off, and no other', () => {
    expect(codexConfig({ env: {} }, {}).plugins).toEqual({
      'chrome@openai-bundled': { enabled: false },
      'browser@openai-bundled': { enabled: false },
      'computer-use@openai-bundled': { enabled: false },
      'unified-computer-use@openai-bundled': { enabled: false }
    })
  })

  it('cannot be talked out of the exclusion by the connection’s own config', () => {
    const config = codexConfig({ config: { shell_environment_policy: { ignore_default_excludes: true } }, env: {} }, {})
    expect(config.shell_environment_policy).toHaveProperty('exclude', ['CODEX_API_KEY', 'RENSHI_MODEL_PROVIDER_API_KEY', 'RENSHI_MCP_TOKEN'])
  })
})

describe('codexSandbox', () => {
  // The keys folder holds Claude's key files and DeepSeek's launch patch (the chat's tool token): not for Codex's shell.
  it('runs every mode short of Full access in the renshi profile, which keeps the agents’ config and the plugin read-only and the keys folder out', () => {
    for (const mode of ['ask', 'acceptEdits', 'auto'] as const) {
      const sandbox = codexSandbox(mode, '/data/agent-context/shop', '/data/agent-keys')
      // An explicit --sandbox would outrank the profile.
      expect(sandbox.sandboxMode).toBeUndefined()
      expect(sandbox.config).toEqual({ default_permissions: 'renshi' })
      expect(sandbox.configOverrides).toEqual([
        'permissions.renshi={extends=":workspace", filesystem={":workspace_roots"={".agents"="read", ".claude"="read", ".codex"="read", ".dsh"="read", ".git"="read", ".github"="read", ".mcp.json"="read", ".vscode"="read", "AGENTS.md"="read", "AGENTS.local.md"="read", "AGENTS.override.md"="read", "CLAUDE.md"="read", "CLAUDE.local.md"="read"}, "/data/agent-context/shop"="read", "/data/agent-keys"="deny"}, network={enabled=true}}'
      ])
    }
  })

  it('writes a Windows plugin path as a TOML string', () => {
    expect(codexSandbox('ask', 'C:\\Users\\a b\\Renshi\\agent-context\\x', 'C:\\k').configOverrides?.[0]).toContain('"C:\\\\Users\\\\a b\\\\Renshi\\\\agent-context\\\\x"="read"')
  })

  it('leaves Full access unsandboxed', () => {
    expect(codexSandbox('bypass', '/data/agent-context/shop', '/data/agent-keys')).toEqual({ sandboxMode: 'danger-full-access' })
  })
})

describe('codexModelChoice', () => {
  const catalog = [
    { slug: 'gpt-reserve', visibility: 'hide', priority: 1 },
    { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list', priority: 4 },
    { slug: 'gpt-6-sol', display_name: 'GPT-6-Sol', visibility: 'list', priority: 2 }
  ]

  it('keeps a model the account is offered, hidden ones too', () => {
    expect(codexModelChoice('gpt-6-luna', catalog)).toEqual({ model: 'gpt-6-luna' })
    expect(codexModelChoice('gpt-reserve', catalog)).toEqual({ model: 'gpt-reserve' })
  })

  it('runs a model the account is not offered on the first listed one, and says so', () => {
    const choice = codexModelChoice('gpt-6.1-sol', catalog)
    expect(choice.model).toBe('gpt-6-sol')
    expect(choice.notice).toContain('"gpt-6.1-sol"')
    expect(choice.notice).toContain('GPT-6-Sol')
  })

  it('leaves the model alone when the catalog cannot be read', () => {
    expect(codexModelChoice('gpt-6.1-sol', undefined)).toEqual({ model: 'gpt-6.1-sol' })
    expect(codexModelChoice('gpt-6.1-sol', [{ slug: 'x', visibility: 'hide' }])).toEqual({ model: 'gpt-6.1-sol' })
  })
})

describe('accountCatalog', () => {
  const bundled = [{ slug: 'gpt-6-sol', visibility: 'list' }]

  it('does not take the catalog bundled with Codex (printed offline) for the account’s', () => {
    expect(accountCatalog([{ slug: 'gpt-6-sol', visibility: 'list' }], bundled)).toBeUndefined()
    expect(accountCatalog([{ slug: 'gpt-6-luna', visibility: 'list' }], bundled)).toEqual([{ slug: 'gpt-6-luna', visibility: 'list' }])
  })

  it('keeps what Codex printed when it has no bundled catalog to show', () => {
    expect(accountCatalog(bundled, undefined)).toEqual(bundled)
    expect(accountCatalog(undefined, undefined)).toBeUndefined()
  })
})

describe('a Codex turn whose connection dropped', () => {
  it('ends without an error once a retry got through', async () => {
    const fake = fakeRunnerHost('codex', { model: 'gpt-6-sol' })
    const runner = new CodexRunner(fake.host)
    const thread = {
      runStreamed: async () => ({
        events: (async function* () {
          yield { type: 'thread.started', thread_id: 't1' }
          yield { type: 'turn.started' }
          yield { type: 'error', message: 'Reconnecting... 2/5' }
          yield { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'Done.' } }
          yield { type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } }
        })()
      })
    }
    await (runner as unknown as { runTurn(t: unknown, i: string, s: AbortSignal): Promise<void> }).runTurn(thread, 'hi', new AbortController().signal)
    expect(fake.calls.find(([name]) => name === 'turnEnded')).toEqual(['turnEnded', undefined])
  })
})

describe('a failed Codex turn', () => {
  it('ends with the reason Codex gave, not the exit code that follows it', async () => {
    const fake = fakeRunnerHost('codex', { model: 'gpt-6.1-sol' })
    const runner = new CodexRunner(fake.host)
    const refused = "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account."
    // What `codex exec` printed for a model the account is not offered, before exiting with code 1.
    const thread = {
      runStreamed: async () => ({
        events: (async function* () {
          yield { type: 'thread.started', thread_id: 't1' }
          yield { type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Model metadata for `gpt-6.1-sol` not found.' } }
          yield { type: 'turn.started' }
          yield { type: 'error', message: refused }
          yield { type: 'turn.failed', error: { message: refused } }
          throw new Error('Codex Exec exited with code 1: Reading prompt from stdin...')
        })()
      })
    }
    await (runner as unknown as { runTurn(t: unknown, i: string, s: AbortSignal): Promise<void> }).runTurn(thread, 'hi', new AbortController().signal)
    expect(fake.calls.find(([name]) => name === 'turnEnded')).toEqual(['turnEnded', refused])
  })
})

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

// Only the pure parts run: no Codex process is started.
vi.mock('@openai/codex-sdk', () => ({ Codex: class {} }))

const { CodexRunner, codexConfig, codexModelChoice, codexSandbox } = await import('./codex')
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

describe("a Codex chat's MCP servers", () => {
  it('read as used or failed after the last call, an error of the tool itself counting as used', () => {
    const fake = fakeRunnerHost('codex')
    const runner = new CodexRunner(fake.host) as unknown as { listed: unknown; handleItem(item: unknown, done: boolean): void }
    const last = () => fake.calls.findLast(([name]) => name === 'setMcpServers')?.[1]
    const call = (extra: object, done = true) => runner.handleItem({ id: 'i', type: 'mcp_tool_call', server: 'pg', tool: 'query', arguments: {}, ...extra }, done)
    // The list could not be read: what one call says is not the whole list.
    call({ status: 'completed' })
    expect(last()).toBe('unknown')
    const pg = { name: 'pg', status: 'unknown', from: 'user' }
    runner.listed = [pg, { name: 'other', status: 'unknown', from: 'user' }]
    call({ status: 'in_progress' }, false)
    expect(last()).toBe('unknown')
    call({ status: 'failed', error: { message: 'connection refused' } })
    expect(last()).toEqual([{ ...pg, status: 'failed', error: 'connection refused' }, { name: 'other', status: 'unknown', from: 'user' }])
    call({ status: 'failed', result: { content: [], isError: true } })
    expect(last()).toMatchObject([{ status: 'used' }, { status: 'unknown' }])
    // A call Codex refused: the server is as it was.
    call({ status: 'failed', error: { message: 'MCP tool call requires approval, but approval policy is never' } })
    expect(last()).toMatchObject([{ status: 'used' }, { status: 'unknown' }])
    // Turned off since, or still not signed in: the list says more than an old call.
    runner.listed = [{ ...pg, status: 'off' }]
    call({ status: 'completed' })
    expect(last()).toMatchObject([{ status: 'off' }])
    runner.listed = [{ ...pg, status: 'needs-sign-in' }]
    call({ status: 'failed', error: { message: '401' } })
    expect(last()).toEqual([{ ...pg, status: 'needs-sign-in' }])
  })
})

// A shebang script stands in for Codex.
describe.skipIf(process.platform === 'win32')("Codex's list of its servers", () => {
  it('is read again at each turn and once a sign-in is done', async () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-codex-'))
    const signedIn = join(root, 'signed-in')
    const executable = join(root, 'codex')
    writeFileSync(
      executable,
      `#!${process.execPath}
const fs = require('fs')
const done = fs.existsSync(${JSON.stringify(signedIn)})
if (process.argv[3] === 'list') console.log(JSON.stringify([{ name: 'gh', auth_status: done ? 'o_auth' : 'not_logged_in', transport: {} }]))
else { console.log('https://sign.in/x\\n'); fs.writeFileSync(${JSON.stringify(signedIn)}, ''); setTimeout(() => process.exit(0), 100) }
`,
      { mode: 0o755 }
    )
    try {
      const fake = fakeRunnerHost('codex')
      const runner = new CodexRunner(fake.host)
      const thread = { runStreamed: async () => ({ events: (async function* () {})() }) }
      Object.assign(runner, { thread, cli: { executable, env: { PATH: process.env.PATH }, cwd: root } })
      const said = () => fake.calls.filter(([name]) => name === 'setMcpServers').map(([, servers]) => (servers === 'unknown' ? servers : (servers as { status: string }[])[0].status))
      await runner.send('one')
      await vi.waitFor(() => expect(said()).toEqual(['unknown', 'needs-sign-in']), 5_000)
      await runner.send('two')
      await vi.waitFor(() => expect(said()).toEqual(['unknown', 'needs-sign-in', 'needs-sign-in']), 5_000)
      expect(await runner.signInMcpServer('gh')).toBe('https://sign.in/x')
      await vi.waitFor(() => expect(said().at(-1)).toBe('unknown'), 5_000)
      expect(said()).toHaveLength(4)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { query, type McpServerStatus, type Query } from '@anthropic-ai/claude-agent-sdk'
import { configureAgents, type AgentsHost } from './host'
import { fakeRunnerHost } from './test-host'
import { CLAUDE_POLL_MS, claudeReported, claudeSignInUrl } from './claude-mcp'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', isPackaged: false }, clipboard: {}, nativeImage: {} }))

const { ClaudeRunner } = await import('./claude')

const server = (name: string, status: McpServerStatus['status'], extra: object = {}) => ({ name, status, ...extra }) as McpServerStatus

describe('claudeReported', () => {
  it('says where each server is set up, by its source, else its scope, and who answers for a claude.ai connector', () => {
    const from = (extra: object) => claudeReported([server('x', 'connected', extra)], true)[0].from
    expect(from({ scope: 'user' })).toBe('user')
    expect(from({ scope: 'local' })).toBe('user')
    expect(from({ scope: 'project' })).toBe('project')
    expect(from({ scope: 'dynamic', source: 'plugin' })).toBe('plugin')
    expect(from({ scope: 'managed' })).toBe('organization')
    expect(from({ source: 'enterprise' })).toBe('organization')
    expect(from({ scope: 'claudeai' })).toBe('claude.ai')
    expect(from({ scope: 'user', config: { type: 'claudeai-proxy', url: 'https://x', id: '1' } })).toBe('claude.ai')
    expect(from({ source: 'dynamic' })).toBe('agent')
    expect(from({})).toBe('agent')
  })

  it('keeps the address, the command and what an error must not repeat, and counts the tools of a connected one only', () => {
    const [web, command] = claudeReported(
      [
        server('web', 'connected', { tools: [{ name: 'a' }, { name: 'b' }], config: { type: 'http', url: 'https://x/k', headers: { Authorization: 'Bearer t' } } }),
        server('cmd', 'failed', { error: 'no', tools: [], config: { command: '/bin/pg', args: ['--key=1'], env: { A: 'v' } } })
      ],
      true
    )
    expect(web).toEqual({ name: 'web', status: 'connected', tools: 2, from: 'agent', url: 'https://x/k', secrets: ['Bearer t'] })
    expect(command).toEqual({ name: 'cmd', status: 'failed', error: 'no', from: 'agent', command: '/bin/pg', secrets: ['--key=1', 'v'] })
  })

  it('reads a pending server as connecting while it is asked again, then as unknown', () => {
    expect(claudeReported([server('x', 'pending')], true)[0].status).toBe('connecting')
    expect(claudeReported([server('x', 'pending')], false)[0].status).toBe('unknown')
    expect(claudeReported([server('x', 'disabled')], true)[0].status).toBe('off')
    expect(claudeReported([server('x', 'needs-auth')], true)[0].status).toBe('needs-sign-in')
  })
})

describe("a running Claude Code's servers", () => {
  const noted = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    noted.mockClear()
    configureAgents({ noteClaudeServers: noted, onSettingsChange: () => {} } as unknown as AgentsHost)
  })
  afterEach(() => void vi.useRealTimers())

  /** A runner on a fake process that answers with each list in turn (the last one again after that). */
  function running(...answers: McpServerStatus[][]) {
    const fake = fakeRunnerHost('claude')
    const reconnected: string[] = []
    const q = {
      supportedCommands: vi.fn(async () => []),
      mcpServerStatus: vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0])),
      reconnectMcpServer: vi.fn(async (name: string) => {
        reconnected.push(name)
        throw new Error('Server status: needs-auth')
      })
    }
    const runner = new ClaudeRunner(fake.host)
    const inner = runner as unknown as { q: unknown; pump(q: unknown): Promise<void>; handle(m: unknown): void }
    inner.q = q
    const reports = () => fake.calls.filter(([name]) => name === 'setMcpServers').map(([, servers]) => servers)
    return { runner, inner, q, reconnected, reports }
  }

  it('are read at its start and asked again while one connects', async () => {
    const { inner, reports, q } = running([server('a', 'pending')], [server('a', 'connected')])
    inner.handle({ type: 'system', subtype: 'init', session_id: 's', mcp_servers: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(reports()).toEqual([[{ name: 'a', status: 'connecting', from: 'agent' }]])
    await vi.advanceTimersByTimeAsync(CLAUDE_POLL_MS)
    expect(reports()).toHaveLength(2)
    expect(reports()[1]).toEqual([{ name: 'a', status: 'connected', from: 'agent' }])
    await vi.advanceTimersByTimeAsync(5_000)
    expect(q.mcpServerStatus).toHaveBeenCalledTimes(2)
  })

  it('are asked for half a minute at most, then read as unknown', async () => {
    const { runner, reports, q } = running([server('a', 'pending')])
    const check = runner.checkMcpServers(true)
    await vi.advanceTimersByTimeAsync(32_000)
    await check
    expect(reports().at(-1)).toEqual([{ name: 'a', status: 'unknown', from: 'agent' }])
    const asked = q.mcpServerStatus.mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(q.mcpServerStatus).toHaveBeenCalledTimes(asked)
    // Never settled: nothing the apps could rely on.
    expect(noted).not.toHaveBeenCalled()
  })

  it('a check reconnects only those that are not connected, and tells the apps once all settled', async () => {
    const all = [server('ok', 'connected'), server('bad', 'failed'), server('auth', 'needs-auth'), server('off', 'disabled')]
    const { runner, reconnected, reports } = running(all, [server('bad', 'pending')], all)
    const check = runner.checkMcpServers(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(reconnected).toEqual(['bad', 'auth'])
    expect(noted).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(CLAUDE_POLL_MS)
    await check
    expect(noted).toHaveBeenCalledOnce()
    expect(reports()).toHaveLength(2)
  })

  it('a read without reconnecting (the list opens) tells the apps nothing, which could start agents again', async () => {
    const { runner, reconnected, reports } = running([server('ok', 'connected'), server('bad', 'failed')])
    await runner.checkMcpServers(false)
    expect(reports()).toHaveLength(1)
    expect(reconnected).toEqual([])
    expect(noted).not.toHaveBeenCalled()
  })

  it('say nothing once the process ended, and a process that cannot answer is unknown', async () => {
    const { runner, inner, reports, q } = running([])
    q.mcpServerStatus.mockRejectedValueOnce(new Error('unknown request'))
    await runner.checkMcpServers(false)
    expect(reports()).toEqual(['unknown'])
    await inner.pump((async function* () {})())
    expect(reports().at(-1)).toBeNull()
    await runner.checkMcpServers(true)
    expect(reports()).toHaveLength(2)
    await expect(runner.signInMcpServer('a')).rejects.toThrow('not running')
  })
})

describe('claudeSignInUrl', () => {
  const dir = mkdtempSync(join(tmpdir(), 'renshi-claude-mcp-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  // The SDK does not declare `mcpAuthenticate`: an update that drops or renames it fails here, not at a user's click.
  it('gets the address through the real SDK, from a fake Claude Code', async () => {
    const cli = join(dir, 'claude.mjs')
    writeFileSync(
      cli,
      `import { createInterface } from 'node:readline'
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.type !== 'control_request') return
  const response = m.request.subtype === 'mcp_authenticate' ? { authUrl: 'https://sign.in/' + m.request.serverName } : { commands: [], models: [], account: {} }
  console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } }))
})`
    )
    const abortController = new AbortController()
    const q = query({
      prompt: { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) },
      options: { pathToClaudeCodeExecutable: cli, abortController, env: { PATH: process.env.PATH, HOME: dir } }
    })
    expect(typeof (q as unknown as { mcpAuthenticate: unknown }).mcpAuthenticate).toBe('function')
    expect(await claudeSignInUrl(q, 'github')).toBe('https://sign.in/github')
    abortController.abort()
  })

  it('refuses when there is no page, no answer in time or no such call', async () => {
    const q = (mcpAuthenticate?: () => Promise<unknown>) => ({ mcpAuthenticate }) as unknown as Query
    await expect(claudeSignInUrl(q(async () => ({})), 'x')).rejects.toThrow('no sign-in page')
    await expect(claudeSignInUrl(q(), 'x')).rejects.toThrow('cannot start the sign-in')
    vi.useFakeTimers()
    const never = expect(claudeSignInUrl(q(() => new Promise(() => {})), 'x')).rejects.toThrow('did not answer')
    await vi.advanceTimersByTimeAsync(15_000)
    await never
    vi.useRealTimers()
  })
})

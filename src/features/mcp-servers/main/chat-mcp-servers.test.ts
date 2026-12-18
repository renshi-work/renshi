import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReportedServer } from '../../agents/main'
import type { ChatId } from '../../../shared/core/ids'
import { QA_PROFILE_ID, STARTER_PROFILES } from '../../../shared/profiles'
import { ChatMcpServers, type ChatMcpHost } from './chat-mcp-servers'
import { mcpServersHandlers } from './handlers'
import { logUnexpected } from './unexpected'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-mcp-chat-'))
  mkdirSync(join(root, 'repo/web'), { recursive: true })
  mkdirSync(join(root, 'repo/.git'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const server = (name: string, status: ReportedServer['status'], extra: Partial<ReportedServer> = {}): ReportedServer => ({ name, status, from: 'user', ...extra })
const linear = { installationId: 'i1', server: 'default', label: 'Linear', name: 'linear' }

function setup(over: Partial<ChatMcpHost> = {}) {
  const runner = { checkMcpServers: vi.fn(async (_reconnect: boolean) => {}), signInMcpServer: vi.fn(async (_name: string) => 'https://sign.in/page') }
  const host = {
    provider: () => 'claude' as const,
    profile: () => STARTER_PROFILES.find((p) => p.id === QA_PROFILE_ID)!,
    env: () => ({ CLAUDE_CONFIG_DIR: join(root, 'home') }),
    cwd: () => join(root, 'repo/web'),
    project: () => join(root, 'repo'),
    runner: () => runner,
    connectors: () => ({ servers: [], exclude: [] }),
    apps: () => [],
    agentServers: () => [],
    claudeAi: () => true,
    background: () => false,
    secrets: () => ['chatT0ken'],
    changed: vi.fn(),
    ...over
  }
  const chat = new ChatMcpServers(host)
  const opener = { url: vi.fn(async () => {}), file: vi.fn(async () => {}) }
  const handlers = mcpServersHandlers({ chatServers: () => chat, opener })
  return { chat, host, runner, opener, open: async (id: string) => handlers.open('c' as ChatId, id) }
}

describe('opening a place', () => {
  it('claude.ai, the sign-in page, the agent’s file and one above the session’s folder', async () => {
    writeFileSync(join(root, 'repo/.mcp.json'), '{"mcpServers":{"top":{"command":"x"}}}')
    const t = setup()
    t.chat.report([server('claude.ai Sentry', 'connected', { from: 'claude.ai' }), server('github', 'needs-sign-in'), server('mine', 'connected'), server('top', 'failed', { from: 'project' })])
    await t.open('own:claude.ai Sentry')
    await t.open('own:github')
    expect(t.opener.url.mock.calls).toEqual([['https://claude.ai/customize/connectors'], ['https://sign.in/page']])
    expect(t.runner.signInMcpServer).toHaveBeenCalledWith('github')
    await t.open('own:mine')
    await t.open('own:top')
    expect(t.opener.file.mock.calls).toEqual([[join(root, 'home/.claude.json')], [join(root, 'repo/.mcp.json')]])
  })

  it('refuses what is no page, what opens in Renshi and what is not in the list', async () => {
    writeFileSync(join(root, 'repo/web/.mcp.json'), '{"mcpServers":{"pg":{"command":"x"}}}')
    const t = setup()
    t.chat.report([server('evil', 'needs-sign-in'), server('pg', 'failed', { from: 'project' }), server('wiki', 'failed', { from: 'organization' })])
    for (const address of ['file:///etc/passwd', 'javascript:alert(1)', 'C:\\x.exe', 'https://a b']) {
      t.runner.signInMcpServer.mockResolvedValueOnce(address)
      await expect(t.open('own:evil')).rejects.toThrow('The server gave no web page.')
    }
    for (const id of ['own:pg', 'own:wiki', 'renshi:qa', 'own:nope', '../../x']) await expect(t.open(id)).rejects.toThrow('no longer in the list')
    expect(t.opener.url).not.toHaveBeenCalled()
    expect(t.opener.file).not.toHaveBeenCalled()
  })

  it('opens nothing for a server signed in meanwhile', async () => {
    const t = setup()
    t.chat.report([server('a', 'needs-sign-in')])
    t.runner.signInMcpServer.mockResolvedValueOnce('')
    await t.open('own:a')
    expect(t.opener.url).not.toHaveBeenCalled()
  })

  it('a sign-in that fails says why, without a secret, and the command to run', async () => {
    const t = setup()
    t.chat.report([server('git hub', 'needs-sign-in', { url: 'https://x.example/s/pathS3cret', secrets: ['headerS3cret'] })])
    t.runner.signInMcpServer.mockRejectedValueOnce(new Error('refused pathS3cret headerS3cret chatT0ken'))
    const error = await t.open('own:git hub').catch((err: Error) => err)
    const message = (error as Error).message
    expect(message).toMatch(/^refused … … …\. You can also run: .*'claude' 'mcp' 'login' 'git hub'$/)
    expect((error as Error).cause).toBeUndefined()
  })

  it('a sign-in on Copilot has no command to give', async () => {
    const t = setup({ provider: () => 'copilot' })
    t.chat.report([server('a', 'needs-sign-in')])
    t.runner.signInMcpServer.mockRejectedValueOnce(new Error('No.'))
    await expect(t.open('own:a')).rejects.toThrow(/^No\.$/)
  })
})

describe('checking again', () => {
  it('reconnects through the agent, once at a time, and not before it runs', async () => {
    const t = setup()
    await t.chat.check(true)
    expect(t.runner.checkMcpServers).not.toHaveBeenCalled()
    t.chat.report([])
    await Promise.all([t.chat.check(true), t.chat.check(true), t.chat.check(false)])
    expect(t.runner.checkMcpServers.mock.calls).toEqual([[true], [false]])
    expect(t.chat.needsRestart()).toBe(false)
  })

  it('a sign-in shows at once which connector is used from the next message', async () => {
    const app = { id: 'i1', server: 'default', label: 'Linear', service: 'Linear', own: { name: 'claude.ai Linear' } }
    let connectors: ReturnType<ChatMcpHost['connectors']> = { servers: [linear], exclude: [] }
    const t = setup({ connectors: () => connectors, apps: () => [app] })
    t.chat.started(connectors)
    t.chat.report([server('claude.ai Linear', 'needs-sign-in', { from: 'claude.ai' })])
    t.chat.toolsListed('linear', 31)
    const row = () => t.chat.list().servers.find((s) => s.id === 'app:i1')
    expect(row()).toMatchObject({ status: 'connected', tools: 31 })
    t.runner.checkMcpServers.mockImplementationOnce(async () => {
      connectors = { servers: [], exclude: [] }
      t.chat.report([server('claude.ai Linear', 'connected', { from: 'claude.ai' })])
    })
    await t.chat.check(true)
    expect(row()).toMatchObject({ status: 'not-used', reason: expect.stringContaining('from your next message') })
    expect(t.chat.needsRestart()).toBe(true)
    // The new process has what the list says.
    t.chat.cleared()
    t.chat.started(connectors)
    t.chat.report([])
    expect(t.chat.needsRestart()).toBe(false)
    expect(row()?.reason).toContain('Not used. ')
  })

  it('opening the list never asks for a new process, whatever changed meanwhile', async () => {
    let connectors: ReturnType<ChatMcpHost['connectors']> = { servers: [linear], exclude: [] }
    const t = setup({ connectors: () => connectors })
    t.chat.report([])
    connectors = { servers: [], exclude: [] }
    await t.chat.check(false)
    expect(t.chat.needsRestart()).toBe(false)
    expect(t.chat.beforeCheck()).toBeUndefined()
    await t.chat.check(true)
    expect(t.chat.needsRestart()).toBe(true)
  })

  it('tells what the connectors were before the checks that changed them, until something else does', async () => {
    const first = { servers: [linear], exclude: [] }
    let connectors: ReturnType<ChatMcpHost['connectors']> = first
    const t = setup({ connectors: () => connectors })
    t.chat.report([])
    const checked = (servers: typeof first.servers) => {
      t.runner.checkMcpServers.mockImplementationOnce(async () => void (connectors = { servers, exclude: [] }))
      return t.chat.check(true)
    }
    await checked([])
    await checked([{ ...linear, installationId: 'i2', server: 'default', name: 'linear_2' }])
    await t.chat.check(true)
    expect(t.chat.beforeCheck()).toEqual(first)
    connectors = { servers: [{ ...linear, label: 'Renamed' }], exclude: [] }
    expect(t.chat.beforeCheck()).toBeUndefined()
  })

  it('a process that ended meanwhile changes nothing', async () => {
    let connectors: ReturnType<ChatMcpHost['connectors']> = { servers: [linear], exclude: [] }
    const t = setup({ connectors: () => connectors })
    t.chat.report([])
    t.runner.checkMcpServers.mockImplementationOnce(async () => {
      t.chat.cleared()
      connectors = { servers: [], exclude: [] }
    })
    await t.chat.check(true)
    expect(t.chat.needsRestart()).toBe(false)
  })
})

describe('the files of the servers', () => {
  it('changed since the start: the agent starts again, not for the rest of the file', () => {
    const file = join(root, 'home/.claude.json')
    mkdirSync(join(root, 'home'))
    writeFileSync(file, '{"mcpServers":{"a":{"command":"x"}},"n":1}')
    const t = setup()
    t.chat.report([])
    // Claude Code rewrites its file all the time, for other projects too.
    writeFileSync(file, '{"n":2,"mcpServers":{"a":{"command":"x"}},"projects":{"/other":{"mcpServers":{"b":{}}}}}')
    expect(t.chat.needsRestart()).toBe(false)
    writeFileSync(file, '{"mcpServers":{"a":{"command":"y"}}}')
    expect(t.chat.needsRestart()).toBe(true)
  })

  it('give the values no error may repeat, though the agent left them out', () => {
    mkdirSync(join(root, 'home'))
    writeFileSync(join(root, 'home/.claude.json'), '{"mcpServers":{"a":{"command":"x","env":{"K":"plainword"}}}}')
    const t = setup()
    t.chat.report([server('a', 'failed', { error: 'refused plainword here' })])
    expect(t.chat.list().servers.find((s) => s.id === 'own:a')?.reason).toBe('Failed. refused … here')
  })
})

describe('a new process waits for the work in the background', () => {
  it('whatever asked for it: the connectors, claude.ai or the files', async () => {
    mkdirSync(join(root, 'home'))
    const file = join(root, 'home/.claude.json')
    const app = { id: 'i1', server: 'default', label: 'Linear', service: 'Linear', own: { name: 'claude.ai Linear' } }
    const asks: ((t: ReturnType<typeof setup>, connect: () => void) => Promise<unknown> | void)[] = [
      (t, connect) => (connect(), t.chat.check(true)),
      (t) => t.open('own:claude.ai Linear'),
      () => writeFileSync(file, '{"mcpServers":{"new":{"command":"x"}}}')
    ]
    for (const ask of asks) {
      writeFileSync(file, '{}')
      let background = true
      let connectors: ReturnType<ChatMcpHost['connectors']> = { servers: [linear], exclude: [] }
      const t = setup({ background: () => background, connectors: () => connectors, apps: () => [app] })
      t.chat.report([server('claude.ai Linear', 'needs-sign-in', { from: 'claude.ai' })])
      await ask(t, () => (connectors = { servers: [], exclude: [] }))
      expect(t.chat.needsRestart()).toBe(false)
      if (!connectors.servers.length) expect(t.chat.list().servers.find((s) => s.id === 'app:i1')?.reason).toContain('Not used once the background work ends.')
      background = false
      expect(t.chat.needsRestart()).toBe(true)
    }
  })
})

it('tells the window of real changes only', () => {
  const t = setup()
  t.chat.cleared()
  t.chat.started({ servers: [], exclude: [] })
  expect(t.host.changed).not.toHaveBeenCalled()
  t.chat.report([server('a', 'connected')])
  t.chat.report([server('a', 'connected')])
  t.chat.toolsListed('qa', 18)
  t.chat.toolsListed('qa', 18)
  expect(t.host.changed).toHaveBeenCalledTimes(2)
})

describe('values in the files, however odd', () => {
  const write = (path: string, mcpServers: object) => {
    mkdirSync(join(root, 'home'), { recursive: true })
    writeFileSync(join(root, path), JSON.stringify({ mcpServers }))
  }

  it('a huge one breaks nothing and shows no secret', () => {
    write('repo/.mcp.json', { big: { command: 'x', args: [JSON.stringify({ filler: 'x'.repeat(100_000), word: 'plantedword' })] } })
    write('home/.claude.json', { other: { command: 'y', env: { API_KEY: 'otherplanted' } } })
    const t = setup()
    t.chat.report([server('big', 'failed', { from: 'project', error: 'bad plantedword chatT0ken' }), server('other', 'failed', { error: 'bad otherplanted' })])
    const { servers } = t.chat.list()
    expect(servers.filter((s) => s.status === 'failed').map((s) => s.reason)).toEqual(['Failed. bad … …', 'Failed. bad …'])
  })

  it('a setting word that is the key of a header or the password of an address is hidden', () => {
    write('repo/.mcp.json', {
      a: { url: 'https://a.example/mcp', headers: { Authorization: 'Digest test' } },
      b: { command: 'x', env: { DATABASE_URL: 'postgres://app:test@db.example/x' } },
      c: { command: 'x', args: ['--header', 'X-Any: Bearer test'] },
      d: { command: 'x', args: ['test'], env: { NODE_ENV: 'test' } }
    })
    const t = setup()
    t.chat.report(['a', 'b', 'c', 'd'].map((name) => server(name, 'failed', { from: 'project', error: 'got test' })))
    expect(t.chat.list().servers.filter((s) => s.status === 'failed').map((s) => s.reason)).toEqual(['Failed. got …', 'Failed. got …', 'Failed. got …', 'Failed. got test'])
  })

  it("one server's plain setting leaves its errors and the others' readable, a secret that is such a word does not", () => {
    write('repo/.mcp.json', { a: { command: 'x', args: ['start'], env: { LOG_LEVEL: 'error' } }, b: { command: 'x' }, c: { command: 'x', env: { DB_PASSWORD: 'error' } } })
    const t = setup()
    const error = 'MCP error -32000: Could not start'
    t.chat.report(['a', 'b', 'c'].map((name) => server(name, 'failed', { from: 'project', error })))
    expect(t.chat.list().servers.filter((s) => s.status === 'failed').map((s) => s.reason)).toEqual([`Failed. ${error}`, `Failed. ${error}`, 'Failed. MCP … -32000: Could not start'])
  })
})

it('an unexpected error never leaves with its own words, and the log says its class and its place', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  class OddError extends Error {}
  const raw = () => {
    throw new OddError('Invalid: /s3cret/\n    at s3cret (/app/s3cret.js:1:1)\n    at /app/s3cret.js:1:1', { cause: 's3cret' })
  }
  const broken = mcpServersHandlers({ chatServers: () => setup({ apps: raw }).chat, opener: { url: raw, file: raw } })
  const t = setup()
  t.runner.checkMcpServers.mockImplementation(async () => raw())
  t.chat.report([server('a', 'needs-sign-in')])
  const opening = mcpServersHandlers({ chatServers: () => t.chat, opener: { url: raw, file: raw } })
  const id = 'c' as ChatId
  for (const [call, message] of [
    [async () => broken.list(id), 'Could not list the MCP servers.'],
    [async () => broken.open(id, 'own:a'), 'Could not open it.'],
    [async () => opening.check(id, true), 'Could not check the MCP servers.'],
    [async () => opening.open(id, 'own:a'), 'Could not open it.']
  ] as const) {
    const err = await call().then(() => undefined, (e: Error) => e)
    expect(err).toMatchObject({ message })
    expect(err!.cause).toBeUndefined()
    expect(err!.stack).not.toContain('s3cret')
  }
  // The log says what and where, in our own code.
  const logged = log.mock.calls.map((c) => c.join(' '))
  expect(logged.map((line) => line.split(' at ')[0])).toEqual(['list', 'open', 'check', 'open'].map((call) => `MCP servers, ${call}: OddError`))
  for (const line of logged) expect(line).toMatch(/ at [^<]*raw[^<]* \(chat-mcp-servers\.test\.ts:\d+:\d+\) < .*chat-mcp-servers\.ts:/)
  expect(logged.join()).not.toMatch(/s3cret|\/app|node_modules/)
  // Its message was changed since: what is left of the first one is not told from the places.
  const changed = new OddError('a\n    at s3cret (/app/s3cret.js:1:1)')
  expect(changed.stack).toContain('s3cret')
  changed.message = 'other'
  logUnexpected('list', changed)
  logUnexpected('list', 's3cret')
  expect(log.mock.calls.slice(4)).toEqual([['MCP servers, list: OddError'], ['MCP servers, list: string']])
  log.mockRestore()
})

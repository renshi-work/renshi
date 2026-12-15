import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PermissionRequest } from '@microsoft/copilot-sdk'
import { afterAll, describe, expect, it, vi } from 'vitest'

// Only the pure parts run: no Copilot runtime is started.
vi.mock('@microsoft/copilot-sdk', () => ({ CopilotClient: class {}, RuntimeConnection: {} }))

const { copilotExecutable } = await import('./copilot-cli')
const { approvedWithoutAsking, copilotBackground, copilotReported, CopilotRunner, copilotTurnFailure, writtenPaths } = await import('./copilot')
const { fakeRunnerHost } = await import('./test-host')

const root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-copilot-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function file(path: string, text = '', mode = 0o644) {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text, { mode })
  return path
}

describe.skipIf(process.platform === 'win32')('copilotExecutable', () => {
  it('runs a native install as it is, through its link', () => {
    const binary = file(join(root, 'brew', 'copilot'))
    mkdirSync(join(root, 'bin'), { recursive: true })
    symlinkSync(binary, join(root, 'bin', 'copilot-native'))
    expect(copilotExecutable(join(root, 'bin', 'copilot-native'))).toEqual({ executable: binary, env: {} })
  })

  it('takes an npm install’s loader to the native binary of its platform package', () => {
    const modules = join(root, 'npm', 'node_modules', '@github')
    const loader = file(join(modules, 'copilot', 'npm-loader.js'), '// loader')
    file(join(modules, 'copilot', 'package.json'), JSON.stringify({ name: '@github/copilot' }))
    const pkg = join(modules, `copilot-${process.platform}-${process.arch}`)
    file(join(pkg, 'package.json'), JSON.stringify({ name: `@github/copilot-${process.platform}-${process.arch}`, exports: { '.': './copilot' } }))
    const binary = file(join(pkg, 'copilot'), '', 0o755)
    symlinkSync(loader, join(root, 'bin', 'copilot'))
    expect(copilotExecutable(join(root, 'bin', 'copilot'))).toEqual({ executable: binary, env: {} })
  })

  it('runs a loader without its platform package as Node', () => {
    const loader = file(join(root, 'other', 'node_modules', '@github', 'copilot', 'npm-loader.js'))
    expect(copilotExecutable(loader)).toEqual({ executable: loader, env: { ELECTRON_RUN_AS_NODE: '1' } })
  })
})

describe('Copilot’s requests that run without asking', () => {
  const cwd = join(root, 'work', 'shop')
  const repo = join(root, 'work', 'app')
  const outside = join(root, 'outside')
  mkdirSync(cwd, { recursive: true })
  mkdirSync(repo, { recursive: true })
  mkdirSync(outside, { recursive: true })
  if (process.platform !== 'win32') {
    // A folder of the project that is a link to somewhere else, and a link to a file that does not exist yet.
    symlinkSync(outside, join(cwd, 'link'))
    symlinkSync(join(outside, 'new.ts'), join(cwd, 'dangling.ts'))
  }
  const servers = new Set(['qa', 'settings'])
  const write = (fileName: string, extra: object = {}) => ({ kind: 'write', fileName, ...extra }) as unknown as PermissionRequest
  const read = (path: string, extra: object = {}) => ({ kind: 'read', path, ...extra }) as unknown as PermissionRequest
  const request = (r: object) => r as unknown as PermissionRequest
  const approved = (r: PermissionRequest, mode: 'ask' | 'acceptEdits' | 'auto' | 'bypass', appRepository?: string, noProfile = false) =>
    approvedWithoutAsking(r, { mode, servers, cwd, appRepository, noProfile })

  it('the app’s own servers always, everything in Full access', () => {
    expect(approved(request({ kind: 'mcp', serverName: 'qa' }), 'ask')).toBe(true)
    expect(approved(request({ kind: 'mcp', serverName: 'linear' }), 'ask')).toBe(false)
    expect(approved(request({ kind: 'shell', fullCommandText: 'rm -rf /' }), 'bypass')).toBe(true)
    expect(approved(request({ kind: 'shell', fullCommandText: 'ls' }), 'acceptEdits')).toBe(false)
  })

  it('reads inside the folder or the app repository, with or without a profile; others are asked unless Full access', () => {
    expect(approved(read('src/a.ts'), 'ask')).toBe(true)
    expect(approved(read(join(repo, 'x.ts')), 'ask', repo)).toBe(true)
    expect(approved(read(join(repo, 'x.ts')), 'ask', repo, true)).toBe(true)
    expect(approved(read('/etc/hosts'), 'ask')).toBe(false)
    expect(approved(read('/etc/hosts'), 'acceptEdits')).toBe(false)
    expect(approved(read('/etc/hosts'), 'bypass')).toBe(true)
    expect(approved(read('src/a.ts', { requestSandboxBypass: true }), 'acceptEdits')).toBe(false)
    expect(approved(read('src/a.ts', { requestSandboxBypass: true }), 'bypass')).toBe(true)
  })

  it('in Auto-accept edits (and Auto, which Copilot runs as it), writes inside the folder or the app repository', () => {
    expect(approved(write('src/a.ts'), 'acceptEdits')).toBe(true)
    expect(approved(write(join(cwd, 'b.ts')), 'auto')).toBe(true)
    expect(approved(write('../outside.ts'), 'acceptEdits')).toBe(false)
    expect(approved(write(join(repo, 'x.ts')), 'acceptEdits', repo)).toBe(true)
    // "No profile": the app repository is there to read, a write there is asked.
    expect(approved(write(join(repo, 'x.ts')), 'acceptEdits', repo, true)).toBe(false)
    expect(approved(write('src/a.ts'), 'ask')).toBe(false)
  })

  it('never a write to another agent’s config, in the folder or the app repository, unless Full access', () => {
    expect(approved(write('.github/mcp.json'), 'acceptEdits')).toBe(false)
    expect(approved(write(join(cwd, '.claude', 'settings.local.json')), 'acceptEdits')).toBe(false)
    expect(approved(write('.MCP.json'), 'auto')).toBe(false)
    expect(approved(write('src/a.ts', { resolvedPath: join(cwd, '.codex', 'config.toml') }), 'acceptEdits')).toBe(false)
    expect(approved(write(join(repo, '.vscode', 'tasks.json')), 'acceptEdits', repo)).toBe(false)
    expect(approved(write('.github/mcp.json'), 'bypass')).toBe(true)
    // Reading it stays unasked.
    expect(approved(read('.github/mcp.json'), 'ask')).toBe(true)
  })

  it('judges every file a write request edits, not only the one it names', () => {
    const edits = (...paths: string[]) => ({ fileEdits: paths.map((path, i) => (i % 2 ? { before: { path, content: '' } } : { after: { path, content: '{}' } })) })
    expect(approved(write('src/a.ts', edits(join(cwd, 'src', 'a.ts'), join(cwd, 'src', 'b.ts'))), 'acceptEdits')).toBe(true)
    expect(approved(write('src/a.ts', edits(join(cwd, 'src', 'a.ts'), join(cwd, '.github', 'mcp.json'))), 'acceptEdits')).toBe(false)
    expect(approved(write('src/a.ts', edits(join(cwd, 'src', 'b.ts'), join(cwd, '.codex', 'config.toml'))), 'acceptEdits')).toBe(false)
    expect(approved(write('src/a.ts', edits(join(cwd, 'src', 'a.ts'), '/etc/x')), 'acceptEdits')).toBe(false)
    expect(approved(write('src/a.ts', edits(join(root, 'outside', 'x.ts'))), 'acceptEdits')).toBe(false)
    expect(writtenPaths(write('src/a.ts', { resolvedPath: '/r/a.ts', fileEdits: [{ before: { path: '/r/old.ts', content: '' }, after: { path: '/r/new.ts', content: '' } }] }))).toEqual([
      'src/a.ts',
      '/r/a.ts',
      '/r/old.ts',
      '/r/new.ts'
    ])
    expect(writtenPaths(read('src/a.ts'))).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('a link into another agent’s config is judged by where it goes', () => {
    mkdirSync(join(cwd, '.github'), { recursive: true })
    symlinkSync(join(cwd, '.github'), join(cwd, 'ci'))
    expect(approved(write('ci/mcp.json'), 'acceptEdits')).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('follows links to where a path really goes', () => {
    expect(approved(write('link/x.ts'), 'acceptEdits')).toBe(false)
    expect(approved(write('link/new/deep/x.ts'), 'acceptEdits')).toBe(false)
    expect(approved(write('dangling.ts'), 'acceptEdits')).toBe(false)
    expect(approved(read('link/x.ts'), 'ask')).toBe(false)
  })

  it('reads the renshi plugin (its skills’ references) without asking, and never writes it unasked', () => {
    const plugin = join(root, 'userData', 'agent-context', 'abc')
    mkdirSync(join(plugin, 'skills'), { recursive: true })
    const withPlugin = (r: PermissionRequest, mode: 'ask' | 'acceptEdits') => approvedWithoutAsking(r, { mode, servers, cwd, plugin })
    expect(withPlugin(read(join(plugin, 'skills', 'build-app', 'references', 'api.md')), 'ask')).toBe(true)
    expect(withPlugin(write(join(plugin, 'hooks', 'hooks.json')), 'acceptEdits')).toBe(false)
    expect(approved(read(join(plugin, 'skills', 'x.md')), 'ask')).toBe(false)
  })

  it('never a write that is managed or leaves the sandbox', () => {
    expect(approved(write('src/a.ts', { managedApprovalRequired: true }), 'acceptEdits')).toBe(false)
    expect(approved(write('src/a.ts', { requestSandboxBypass: true }), 'acceptEdits')).toBe(false)
    expect(approved(write('src/a.ts', { resolvedPath: '/etc/passwd' }), 'acceptEdits')).toBe(false)
  })

  it('never anything a managed policy wants a person to answer, whatever the mode', () => {
    expect(approved(request({ kind: 'mcp', serverName: 'qa', managedApprovalRequired: true }), 'bypass')).toBe(false)
    expect(approved(read('src/a.ts', { managedApprovalRequired: true }), 'bypass')).toBe(false)
    expect(approved(write('src/a.ts', { managedApprovalRequired: true }), 'bypass')).toBe(false)
  })
})

describe('copilotTurnFailure', () => {
  it('a turn we stopped ends quietly and keeps the process', () => {
    expect(copilotTurnFailure(new Error('Operation aborted'), true)).toEqual({ error: undefined, reset: false })
    // Whatever the wording: our own abort decides, not the message.
    expect(copilotTurnFailure(new Error('Connection closed'), true)).toEqual({ error: undefined, reset: false })
  })

  it('any other failure is shown and the next message starts a new process', () => {
    expect(copilotTurnFailure(new Error('pipe closed'), false)).toEqual({ error: 'pipe closed', reset: true })
    expect(copilotTurnFailure(new Error('Request timed out'), false)).toEqual({ error: 'Request timed out', reset: true })
    expect(copilotTurnFailure('exited', false)).toEqual({ error: 'exited', reset: true })
  })
})

describe('copilotBackground', () => {
  type Task = Parameters<typeof copilotBackground>[0][number]
  const at = '2026-12-10T10:00:00.000Z'
  const agent = (id: string, status: string, extra: object = {}) =>
    ({ type: 'agent', id, toolCallId: `call-${id}`, description: `task ${id}`, status, startedAt: at, executionMode: 'background', ...extra }) as unknown as Task
  const shell = (id: string, status: string) =>
    ({ type: 'shell', id, description: '', command: 'pnpm dev', status, startedAt: at, executionMode: 'background' }) as unknown as Task

  it('lists a background agent while it runs', () => {
    expect(copilotBackground([agent('a', 'running', { displayName: 'Explore' })])).toEqual([
      { id: 'a', kind: 'agent', description: 'Explore', startedAt: Date.parse(at), toolUseId: 'call-a' }
    ])
  })

  it('drops an agent that has finished its work, idle or ended', () => {
    expect(copilotBackground(['idle', 'completed', 'failed', 'cancelled'].map((s, i) => agent(String(i), s)))).toEqual([])
  })

  it('keeps an idle shell: a live process waiting for input', () => {
    expect(copilotBackground([shell('s', 'idle'), shell('t', 'completed')])).toEqual([
      { id: 's', kind: 'shell', description: 'pnpm dev', startedAt: Date.parse(at) }
    ])
  })

  it('leaves out a sync task', () => {
    expect(copilotBackground([agent('a', 'running', { executionMode: 'sync' })])).toEqual([])
  })

  it('falls back to now without a start time', () => {
    expect(copilotBackground([agent('a', 'running', { startedAt: '' })], 42)[0].startedAt).toBe(42)
  })
})

describe("a Copilot chat's MCP servers", () => {
  it('say where they come from and how they are', () => {
    const list = (status: string, source?: string) => copilotReported([{ name: 'x', status, source } as never], new Map([['x', 4]]))[0]
    expect(list('connected', 'user')).toEqual({ name: 'x', status: 'connected', tools: 4, from: 'user' })
    expect(list('failed', 'workspace')).toEqual({ name: 'x', status: 'failed', from: 'project' })
    expect(list('needs-auth', 'managed')).toMatchObject({ status: 'needs-sign-in', from: 'organization' })
    expect(list('pending', 'plugin')).toMatchObject({ status: 'connecting', from: 'plugin' })
    expect(list('disabled', 'builtin')).toMatchObject({ status: 'off', from: 'agent' })
    expect(list('stopped', 'account')).toMatchObject({ status: 'unknown', from: 'agent' })
    expect(list('not_configured')).toMatchObject({ status: 'unknown', from: 'agent' })
  })

  /** A runner on a fake session. */
  function running(servers: object[], login: object = {}) {
    const fake = fakeRunnerHost('copilot')
    const mcp = {
      list: vi.fn(async () => ({ servers })),
      listTools: vi.fn(async () => ({ tools: [{}, {}, {}] })),
      restartServer: vi.fn(async () => {
        throw new Error('no')
      }),
      oauth: { login: vi.fn(async () => login) }
    }
    const runner = new CopilotRunner(fake.host)
    Object.assign(runner, { session: { rpc: { mcp }, disconnect: async () => {} }, servers: new Set(['qa']) })
    return { runner, mcp, reports: () => fake.calls.filter(([name]) => name === 'setMcpServers').map(([, list]) => list) }
  }

  it('are counted once per connection, Renshi’s own left to Renshi', async () => {
    const { runner, mcp, reports } = running([{ name: 'qa', status: 'connected' }, { name: 'gh', status: 'connected', source: 'user' }])
    const changed = () => (runner as unknown as { handle(e: object): void }).handle({ type: 'session.mcp_server_status_changed', data: {} })
    changed()
    changed()
    await vi.waitFor(() => expect(reports()).toHaveLength(2))
    expect(reports()[1]).toEqual([{ name: 'qa', status: 'connected', from: 'agent' }, { name: 'gh', status: 'connected', tools: 3, from: 'user' }])
    expect(mcp.listTools).toHaveBeenCalledOnce()
  })

  it('a check restarts the failed ones only', async () => {
    const { runner, mcp, reports } = running([{ name: 'a', status: 'failed' }, { name: 'b', status: 'needs-auth' }, { name: 'c', status: 'connected' }])
    await runner.checkMcpServers(true)
    expect(mcp.restartServer.mock.calls).toEqual([[{ serverName: 'a' }]])
    expect(reports()).toHaveLength(1)
  })

  it('a sign-in gives its address, or reads the list again when it was done already', async () => {
    const asked = running([], { authorizationUrl: 'https://sign.in' })
    expect(await asked.runner.signInMcpServer('b')).toBe('https://sign.in')
    expect(asked.mcp.oauth.login).toHaveBeenCalledWith({ serverName: 'b', clientName: 'Renshi' })
    const done = running([])
    expect(await done.runner.signInMcpServer('b')).toBe('')
    expect(done.reports()).toEqual([[]])
  })

  it('are unknown on a runtime without the call, and gone with the process', async () => {
    const { runner, mcp, reports } = running([])
    mcp.list.mockRejectedValue(new Error('Method not found'))
    await runner.checkMcpServers(false)
    expect(reports()).toEqual(['unknown'])
    runner.dispose()
    expect(reports().at(-1)).toBeNull()
  })
})

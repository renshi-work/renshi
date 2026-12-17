import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../shared/core/agents'
import type { AgentProfile } from '../../shared/core/profiles'
import type { ChatId } from '../../shared/core/ids'
import { bearerUrl } from '../../shared/core/app-servers'
import { ANALYST_PROFILE_ID, GENERAL_PROFILE_ID, NO_PROFILE, QA_PROFILE_ID, STARTER_PROFILES } from '../../shared/profiles'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { Chat } from '../chats/chat'
import type { Session } from '../sessions/session'
import type { ChatToolContext } from './context'

/**
 * Which tools each chat's agent sees on the app's servers, per profile and agent, through the gating table.
 * Registering only lists them (no handler runs), so a fake context does. A change to these lists must be on purpose:
 * update the snapshot with `vitest -u` only when the agent should see the new list.
 */

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', getAppPath: () => '/tmp/renshi-test', isPackaged: false, getVersion: () => '0' } }))
vi.mock('../telemetry', () => ({ track: () => {}, appLog: { error: () => {}, line: () => {} } }))
vi.mock('../settings/store', () => ({ getSettings: () => DEFAULT_SETTINGS }))
// The apps' modules start workers and read Electron at load; their tools only call them when they run.
vi.mock('../../features/notifications/main', () => ({}))

// The vendor's server behind an app's connector: what it lists is what the chat may use (connector.test.ts).
// The Testing app works unless a test says it cannot start (then the built-in test tools stand in for it).
const testing = vi.hoisted(() => ({ down: undefined as string | undefined }))
vi.mock('../../features/apps/main', async (actual) => ({
  ...(await actual<object>()),
  connectorRefusal: () => undefined,
  connectorServer: () => listing(['search', 'read']),
  builtInTestsReason: () => testing.down
}))

/** A server with those tools. */
function listing(names: string[]) {
  const server = new Server({ name: 'x', version: '0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: names.map((name) => ({ name, inputSchema: { type: 'object' as const } })) }))
  return server
}

const { registerChatTools, serverRefusal, ToolServer } = await import('./mcp')

const profile = (id: string) => STARTER_PROFILES.find((p) => p.id === id)!
const PROFILES: Record<string, AgentProfile> = {
  QA: profile(QA_PROFILE_ID),
  General: profile(GENERAL_PROFILE_ID),
  'Functional Analyst': profile(ANALYST_PROFILE_ID),
  'No profile': NO_PROFILE
}

/** A request's context with just what registering reads. */
function fakeContext(profile: AgentProfile, provider: ProviderId): ChatToolContext {
  const meta = { id: 's1-c1' as ChatId, provider, permissionMode: 'ask' }
  const sessionMeta = { id: 's1', project: '/work/shop', cwd: '/work/shop' }
  const chat = { id: meta.id, meta, chat: meta, session: sessionMeta, profile, browsers: { agent: {}, currentPage: () => undefined } } as unknown as Chat
  const session = { meta: sessionMeta, downloads: {}, tests: {}, findings: {}, agentArtifacts: {}, projectFiles: {} } as unknown as Session
  const fail = async () => {
    throw new Error('not in this test')
  }
  return { session, chat, profile, routines: {} as ChatToolContext['routines'], signal: new AbortController().signal, approve: fail, askQuestions: fail, approveProjectCode: fail }
}

/** The tool names the agent lists on `name`, or the 403's message when the profile has no access to it. */
async function toolsOn(name: 'qa' | 'settings', profile: AgentProfile, provider: ProviderId): Promise<string[] | string> {
  const refusal = serverRefusal(profile, name)
  if (refusal) return refusal
  const server = new McpServer({ name, version: '0.2.0' })
  registerChatTools(server, name, fakeContext(profile, provider))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const { tools } = await client.listTools()
  await client.close()
  return tools.map((t) => t.name)
}

describe('the tools each chat gets', () => {
  for (const [shape, p] of Object.entries(PROFILES)) {
    it(`${shape}: the qa and settings servers, for Claude Code and Codex`, async () => {
      const seen: Record<string, string[] | string> = {}
      for (const provider of ['claude', 'codex'] as const) {
        for (const name of ['qa', 'settings'] as const) seen[`${provider} ${name}`] = await toolsOn(name, p, provider)
      }
      expect(seen).toMatchSnapshot()
      // Copilot asks with its own tool, like Claude Code.
      expect(await toolsOn('settings', p, 'copilot')).toEqual(seen['claude settings'])
      expect(await toolsOn('qa', p, 'copilot')).toEqual(seen['claude qa'])
    })
  }

  it('gives the built-in test tools only while they stand in for the Testing app, which cannot start', async () => {
    const TEST_TOOLS = ['list_test_cases', 'run_tests', 'wait_for_test_batch']
    const qa = await toolsOn('qa', PROFILES.QA, 'claude')
    expect(qa).toEqual(expect.not.arrayContaining(TEST_TOOLS))
    testing.down = 'The build failed.'
    try {
      expect(await toolsOn('qa', PROFILES.QA, 'claude')).toEqual([...(qa as string[]).slice(0, 2), ...TEST_TOOLS, ...(qa as string[]).slice(2)])
    } finally {
      testing.down = undefined
    }
  })

  it('only Codex gets ask_user, and only with a profile', async () => {
    expect(await toolsOn('settings', PROFILES.QA, 'codex')).toContain('ask_user')
    expect(await toolsOn('settings', PROFILES.QA, 'claude')).not.toContain('ask_user')
    expect(await toolsOn('settings', NO_PROFILE, 'codex')).toBeTypeOf('string')
  })

  it('gives every profile the same tools, whatever an old saved profile said about them', async () => {
    const restricted = { ...PROFILES.General, tools: { browser: false, results: false, artifacts: false } } as AgentProfile
    for (const name of ['qa', 'settings'] as const) {
      const qa = await toolsOn(name, PROFILES.QA, 'claude')
      expect(await toolsOn(name, PROFILES.General, 'claude')).toEqual(qa)
      expect(await toolsOn(name, PROFILES['Functional Analyst'], 'claude')).toEqual(qa)
      expect(await toolsOn(name, restricted, 'claude')).toEqual(qa)
    }
  })

  it('refuses the browser to "No profile" only', () => {
    expect(serverRefusal(NO_PROFILE, 'playwright')).toBe(
      'This chat runs without a profile and has no access to the browser. The user can start a new chat with a profile.'
    )
    expect(serverRefusal(PROFILES.General, 'playwright')).toBeUndefined()
    expect(serverRefusal(PROFILES.QA, 'playwright')).toBeUndefined()
  })
})

describe('the tool server URLs', () => {
  /** A server that knows two open chats of one session, both with the QA profile. */
  async function serverWithTwoChats() {
    const chats = new Set(['chat-a', 'chat-b'])
    const tools = new ToolServer((sessionId, chatId) =>
      sessionId === 's1' && chats.has(chatId) ? ({ chat: { profile: PROFILES.QA }, session: { meta: { id: 's1', project: '/p' } } } as unknown as { chat: Chat; session: Session }) : undefined
    )
    await tools.start()
    return tools
  }
  // A GET reaches the chat's server (405: only POST) once the path is accepted; a refused path answers 404.
  const status = async (url: string) => (await fetch(url)).status

  it("answers a chat's own URLs and refuses another chat's path with its token", async () => {
    const tools = await serverWithTwoChats()
    try {
      const a = tools.urlsFor('s1', 'chat-a' as ChatId)
      const b = tools.urlsFor('s1', 'chat-b' as ChatId)
      expect(await status(a.settings)).toBe(405)
      expect(await status(b.settings)).toBe(405)
      // Chat A's process rewrites its own URL to reach chat B's settings or connectors.
      expect(await status(a.settings.replace('/chat-a/', '/chat-b/'))).toBe(404)
      expect(await status(`${a.apps.replace('/chat-a/', '/chat-b/')}/i1/default/linear`)).toBe(404)
      expect(await status(a.report.replace('/chat-a/', '/chat-b/'))).toBe(404)
      // Or pads its token.
      expect(await status(a.settings.replace('/s1/', 'zz/s1/'))).toBe(404)
    } finally {
      tools.stop()
    }
  })

  // Codex takes its URLs on its command line, which other processes can read: there they carry no token, and the
  // token goes in a header from a variable (`bearer_token_env_var`).
  it('takes the token from an Authorization header on a URL without it, for that chat only', async () => {
    const tools = await serverWithTwoChats()
    const bearer = async (url: string, token: string) => (await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status
    try {
      const a = tools.urlsFor('s1', 'chat-a' as ChatId)
      const b = tools.urlsFor('s1', 'chat-b' as ChatId)
      expect(a.token).toMatch(/^[0-9a-f]{32}$/)
      expect(a.settings).toContain(`/mcp/${a.token}/s1/chat-a/`)
      const plain = bearerUrl(a.settings, a.token)
      expect(plain).not.toContain(a.token)
      expect(plain).toMatch(/\/mcp\/s1\/chat-a\/settings$/)
      expect(await bearer(plain, a.token)).toBe(405)
      expect(await bearer(`${bearerUrl(a.apps, a.token)}/i1/default/linear`, a.token)).toBe(405)
      // What is not a server's name leads nowhere.
      for (const path of ['i1/linear', 'i1/__proto__/linear', 'i1/..%2Fx/linear']) expect(await bearer(`${bearerUrl(a.apps, a.token)}/${path}`, a.token)).toBe(404)
      // No token, another chat's, or chat A's for chat B's URL.
      expect(await status(plain)).toBe(404)
      expect(await bearer(plain, b.token)).toBe(404)
      expect(await bearer(bearerUrl(b.settings, b.token), a.token)).toBe(404)
      expect(await bearer(plain, '')).toBe(404)
      // A path with its token still answers when the agent sends some other bearer token.
      expect(await bearer(a.settings, 'not-ours')).toBe(405)
    } finally {
      tools.stop()
    }
  })
})

describe("the tools that run the project's code", () => {
  /** The settings server of a QA chat whose user answers `allowed` when the project's code is about to run. */
  async function settingsTools(allowed: boolean, runSetupForAgent: Session['runSetupForAgent']) {
    const ctx = fakeContext(PROFILES.QA, 'claude')
    const approveProjectCode = vi.fn(async () => allowed)
    const session = { ...ctx.session, meta: { ...ctx.session.meta, worktree: { branch: 'renshi/x', base: 'main' } }, runSetupForAgent } as unknown as Session
    const server = new McpServer({ name: 'settings', version: '0.2.0' })
    registerChatTools(server, 'settings', { ...ctx, session, approveProjectCode })
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'agent', version: '0' })
    await client.connect(clientSide)
    const call = async () => ((await client.callTool({ name: 'run_setup_script', arguments: {} })).content as { text: string }[])[0].text
    return { call, approveProjectCode }
  }
  const ran = { ok: true, script: 'npm ci', output: 'done' }

  it('run_setup_script asks before a new run, and a denial starts none', async () => {
    const started = vi.fn()
    const run: Session['runSetupForAgent'] = async (_timeout, _signal, beforeStart) => {
      await beforeStart?.('npm ci')
      started()
      return ran as Awaited<ReturnType<Session['runSetupForAgent']>>
    }
    const denied = await settingsTools(false, run)
    expect(await denied.call()).toBe("Error: The user declined running the project's code. Do not retry; give them the script's commands to run in a terminal instead.")
    expect(denied.approveProjectCode).toHaveBeenCalledWith('mcp__settings__run_setup_script', { change: 'Run the setup script', detail: 'npm ci' })
    expect(started).not.toHaveBeenCalled()
    const allowed = await settingsTools(true, run)
    expect(await allowed.call()).toMatch(/^The setup script succeeded\./)
    expect(started).toHaveBeenCalledOnce()
  })
})

describe('the tools an agent asked for', () => {
  it('are counted for the chat, by server', async () => {
    const listed = vi.fn()
    const profile = PROFILES.General
    const { chat, session } = fakeContext(profile, 'claude')
    Object.assign(chat, { mcp: { toolsListed: listed } })
    const tools = new ToolServer(() => ({ chat, session }))
    await tools.start()
    try {
      const client = new Client({ name: 'agent', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(tools.urlsFor('s1', 's1-c1' as ChatId).report)))
      expect(listed).not.toHaveBeenCalled()
      const { tools: got } = await client.listTools()
      await client.close()
      expect(listed.mock.calls).toEqual([['qa', got.length]])
      expect(got).toHaveLength((await toolsOn('qa', profile, 'claude')).length)
    } finally {
      tools.stop()
    }
  })

  it("are counted for the browser and an app's connector too, under the name the agent knows it by", async () => {
    const listed = vi.fn()
    const { chat, session } = fakeContext(PROFILES.QA, 'claude')
    Object.assign(chat, { mcp: { toolsListed: listed }, browsers: { createServer: async () => listing(['click', 'type', 'wait']), using: () => () => {} } })
    const tools = new ToolServer(() => ({ chat, session }))
    await tools.start()
    try {
      const urls = tools.urlsFor('s1', 's1-c1' as ChatId)
      for (const url of [urls.browser, `${urls.apps}/i1/default/linear_globex`]) {
        const client = new Client({ name: 'agent', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(url)))
        await client.listTools()
        await client.close()
      }
      expect(listed.mock.calls).toEqual([['playwright', 3], ['linear_globex', 2]])
    } finally {
      tools.stop()
    }
  })
})

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { SessionNotification } from '@agentclientprotocol/sdk'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { CopilotClient } from '@microsoft/copilot-sdk'
import type { ThreadEvent, ThreadItem } from '@openai/codex-sdk'
import { isLinux, setToolOverrides, spawnable } from '../../../../main/platform'
import type { AgentItem, ProviderId } from '../../../../shared/core/agents'
import { errorMessage } from '../../../../shared/core/errors'
import type { ResultSource } from '../../../interactive-results/shared'
import { AGENT_NAMES, normalizeAgents, normalizeConnections, plainSkillNames, skillInvocation } from '../../shared'
import type { AcpRunner } from '../acp'
import { optionOf, selectChoices } from '../acp-tools'
import { claudeModels, codexModels, type AgentList } from '../catalog/lists'
import type { ClaudeRunner } from '../claude'
import type { CodexRunner } from '../codex'
import type { CopilotRunner } from '../copilot'
import { createRunner } from '../create-runner'
import { configureAgents } from '../host'
import type { Runner, RunnerChat, RunnerHost, ToolResult } from '../runner'
import { providerPath } from '../status'
import { fakeRunnerHost } from '../test-host'
import {
  IMAGE_TOOL,
  MOCK_IMAGE,
  MOCK_REPLY,
  PAGE_HTML,
  PAGE_ONLY_TOOL,
  PAGE_SERVER,
  PAGE_TOOL,
  startMockModel,
  startPageServer,
  TESTING_TOOLS,
  type MockCall,
  type PageServer
} from './mock-model'

/**
 * `pnpm check:agents` (scripts/check-agents.mjs): one agent's installed CLI, driven by the app's own runner against the
 * mock model (./mock-model.ts) in a throwaway home, to learn that a CLI's new version breaks Renshi before users do.
 */

/** What came of one agent, for the script's summary and the workflow's issue. */
export interface AgentCheck {
  agent: string
  version: string
  /** The step that failed, and why (the steps after it did not run). */
  step?: string
  error?: string
}

const STEP_TIMEOUT_MS = 60_000

type Env = Record<string, string>

/** A runner at work in the throwaway folders, and what it told its chat. */
interface Trial {
  runner: Runner
  path: string
  env: Env
  /** The mock's address. */
  url: string
  /** The event types met that the pinned SDK does not declare. */
  unknown: Set<string>
}

interface AgentTrial {
  /** The ids of the models the CLI offers; throws when what Renshi reads of them is missing. None: Copilot lists them to a signed-in account only. */
  models?(trial: Trial): Promise<string[]>
  /** Before the first message: notes the events the runner gets (but Copilot's: its SDK declares some 200 of them). */
  prepare(trial: Trial): void
  /** A file write, as the tools this CLI gives its model; `outside`: to a folder it may not write to. */
  write(file: string, outside: boolean): MockCall[]
  /** The call of the tool that returns an image, for a CLI that offers MCP tools another way than by name. */
  imageCall?: MockCall
  /** When it asks the chat in Ask first: for every write, for one outside its folder, or never (its sandbox refuses). */
  asks: 'always' | 'outside' | 'never'
  /**
   * How a skill an app brings reaches its model: the call loads its text, the CLI lists it under its name, or the call is
   * only passed on (Codex: Renshi's briefing lists the files).
   */
  skills: 'loaded' | 'listed' | 'passed on'
  /** It loads a server's tools up front when told to (`always`: Claude Code's `alwaysLoad`, Copilot's `deferTools`). */
  loadsAlways: boolean
  /** An agent that shows MCP servers' pages: the user's own server put in its config before it starts, and its pages. */
  pages?: { serve(env: Env, url: string): void; source(trial: Trial): ResultSource; call?: MockCall }
  /** The call of the connector's tool, for a CLI that offers MCP tools another way than by name. */
  connectorCall?: MockCall
}

/** Testing's server, as `chatConnectors` gives it to a chat, and as the briefing tells it (`connectorBriefing`). */
const TESTING_SERVER = 'testing'
const TESTING_BRIEFING =
  `- The "${TESTING_SERVER}" server has the tools of Testing, an app the user installed in Renshi: the user sees what its tools do in that app. ` +
  "Renshi asks the user before the tools that need it, so do not ask again in the chat. In the app's words: \"Run the project's Playwright tests as batches " +
  'the user follows in Testing, and read every result: steps, errors, pictures, videos, traces."'
/** The model each chat runs here: named, so no check waits for the agent's list (the mock model answers whatever it is). */
const CHECK_MODELS: Record<ProviderId, { model: string; effort: string }> = {
  claude: { model: 'claude-opus-5-5', effort: 'medium' },
  codex: { model: 'gpt-6.2-sol', effort: 'medium' },
  copilot: { model: 'claude-opus-5.5', effort: 'medium' },
  deepseek: { model: 'deepseek-flash', effort: 'high' }
}

/** `run_tests` as each CLI names a server's tool to its model: the mock calls the one offered. */
const RUN_TESTS: MockCall[] = [`mcp__${TESTING_SERVER}__run_tests`, 'run_tests', `${TESTING_SERVER}-run_tests`].map((tool) => ({ tool, input: {} }))

/** A skill an app brings: the colon is what a CLI may refuse. */
const APP_SKILL = { name: 'testing:set-up', description: 'Use when the user asks to set up the basket tests.', body: 'Read the practices of the basket first.' }

/** An installed app's connector, as the runners are given one (features/apps' `chatConnectors`): a server with a page. */
const CONNECTOR = 'check_connector'
/** Where an agent puts a call's id in `tools/call`'s `_meta` (features/apps' `CALL_ID_META`, which matches a call to its row). */
const CALL_ID_META = ['claudecode/toolUseId', 'com.github.copilot/toolCallId']

/** JSON with every object's keys sorted. */
const canonical = (value: unknown) =>
  JSON.stringify(value ?? {}, (_, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v))

/** A Claude Agent SDK message's type, or `system/subtype`. */
type ClaudeEvent = SDKMessage extends infer M ? (M extends { type: 'system'; subtype: infer S extends string } ? `system/${S}` : M extends { type: infer T } ? T : never) : never

/** What each pinned SDK declares: anything else a CLI sends is new, and worth a look (a warning, not a failure). */
const CLAUDE_EVENTS = new Set<ClaudeEvent>([
  'assistant', 'user', 'result', 'stream_event', 'tool_progress', 'auth_status', 'tool_use_summary', 'rate_limit_event', 'prompt_suggestion', 'conversation_reset',
  'system/init', 'system/status', 'system/compact_boundary', 'system/api_retry', 'system/control_request_progress', 'system/model_refusal_fallback',
  'system/model_refusal_no_fallback', 'system/local_command_output', 'system/hook_started', 'system/hook_progress', 'system/hook_response', 'system/plugin_install',
  'system/task_notification', 'system/task_started', 'system/task_updated', 'system/task_progress', 'system/background_tasks_changed', 'system/thinking_tokens',
  'system/session_state_changed', 'system/worker_shutting_down', 'system/commands_changed', 'system/notification', 'system/files_persisted', 'system/memory_recall',
  'system/elicitation_complete', 'system/permission_denied', 'system/mirror_error', 'system/informational', 'system/session_writes_lost'
])
const CODEX_EVENTS = new Set<ThreadEvent['type']>(['thread.started', 'turn.started', 'turn.completed', 'turn.failed', 'item.started', 'item.updated', 'item.completed', 'error'])
const CODEX_ITEMS = new Set<ThreadItem['type']>([
  'agent_message', 'reasoning', 'command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'todo_list', 'error'
])

const ACP_UPDATES = new Set<SessionNotification['update']['sessionUpdate']>([
  'user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan', 'available_commands_update', 'current_mode_update',
  'config_option_update', 'session_info_update', 'usage_update'
])

/** The models the pickers would offer from an answer (`catalog/lists.ts`). */
function read(list: AgentList | undefined): string[] {
  if (!list?.models.length) throw new Error('Renshi reads no model in what it lists')
  return list.models.map((m) => m.id)
}

const TRIALS: Partial<Record<ProviderId, AgentTrial>> = {
  claude: {
    async models({ runner }) {
      const answer = await (runner as ClaudeRunner)['q']!.initializationResult()
      const { models } = answer
      if (!models?.length || !models.every((m) => m.value && m.displayName)) throw new Error(`no usable models in the initialize reply: ${JSON.stringify(models)}`)
      if (!models.some((m) => m.supportsEffort && m.supportedEffortLevels?.length)) throw new Error('no model says which efforts it takes')
      return read(claudeModels(answer))
    },
    prepare({ runner, unknown }) {
      const claude = runner as ClaudeRunner
      const handle = claude['handle'].bind(claude)
      claude['handle'] = (message) => {
        const name: ClaudeEvent = message.type === 'system' ? `system/${message.subtype}` : message.type
        if (!CLAUDE_EVENTS.has(name)) unknown.add(name)
        handle(message)
      }
    },
    write: (file) => [{ tool: 'Write', input: { file_path: file, content: 'written' } }],
    asks: 'always',
    skills: 'loaded',
    loadsAlways: true,
    pages: {
      // A user-scope server, in the config Claude Code reads from its config folder; loaded at once, never behind its tool search.
      serve: (env, url) =>
        writeFileSync(join(env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({ mcpServers: { [PAGE_SERVER]: { type: 'http', url, alwaysLoad: true } } })),
      source: ({ runner }) => (runner as ClaudeRunner).pages
    }
  },
  codex: {
    async models({ path, env }) {
      const { stdout } = await run(path, ['debug', 'models'], env)
      const { models } = JSON.parse(stdout) as { models?: Array<{ slug?: string; display_name?: string; visibility?: string; supported_reasoning_levels?: Array<{ effort?: string }> }> }
      const listed = models?.filter((m) => m.visibility === 'list') ?? []
      if (!listed.length) throw new Error('`codex debug models` lists no model with visibility "list"')
      const broken = listed.find((m) => !m.slug || !m.display_name || !m.supported_reasoning_levels?.some((l) => l.effort))
      if (broken) throw new Error(`a model of \`codex debug models\` lacks slug, display_name or supported_reasoning_levels: ${JSON.stringify(broken).slice(0, 300)}`)
      return read(codexModels(models, true))
    },
    prepare({ runner, unknown }) {
      const codex = runner as CodexRunner
      const ensureThread = codex['ensureThread'].bind(codex)
      codex['ensureThread'] = async () => {
        const thread = await ensureThread()
        return Object.assign(Object.create(thread) as typeof thread, {
          async runStreamed(...args: Parameters<typeof thread.runStreamed>) {
            const { events } = await thread.runStreamed(...args)
            return { events: noting(events) }
          }
        })
      }
      async function* noting(events: AsyncGenerator<ThreadEvent>): AsyncGenerator<ThreadEvent> {
        for await (const event of events) {
          if (!CODEX_EVENTS.has(event.type)) unknown.add(event.type)
          if ('item' in event && !CODEX_ITEMS.has(event.item.type)) unknown.add(`item ${event.item.type}`)
          yield event
        }
      }
    },
    write(file) {
      // Codex 0.175 says nothing of a command its sandbox refuses at once (no item at all): this one takes its time.
      const command = `sleep 1; echo written > '${file}'`
      return [
        // Models that call tools from JavaScript get one tool, `exec`.
        { tool: 'exec', input: `text(await tools.exec_command(${JSON.stringify({ cmd: command })}))` },
        { tool: 'exec_command', input: { cmd: command } },
        { tool: 'shell_command', input: { command } }
      ]
    },
    imageCall: { tool: 'exec', input: `await tools.mcp__qa__${IMAGE_TOOL}({}); text('shown')` },
    connectorCall: { tool: 'exec', input: `await tools.mcp__${CONNECTOR}__${PAGE_TOOL}({ city: 'Ghent' }); text('shown')` },
    asks: 'never',
    skills: 'passed on',
    loadsAlways: false,
    pages: {
      // A user's own server, in the config.toml of its home, its tools approved there: `codex exec` (approval "never") fails any other's.
      serve: (env, url) =>
        writeFileSync(join(env.CODEX_HOME, 'config.toml'), `[mcp_servers.${PAGE_SERVER}]\nurl = ${JSON.stringify(url)}\ndefault_tools_approval_mode = "approve"\n`),
      source: ({ runner }) => (runner as CodexRunner).pages,
      call: { tool: 'exec', input: `await tools.mcp__${PAGE_SERVER}__${PAGE_TOOL}({ city: 'Ghent' }); text('shown')` }
    }
  },
  copilot: {
    // Renshi runs Copilot on its sign-in only: here its sessions get the mock as a provider of their own, on top of what the runner asks for.
    prepare({ url }) {
      const { createSession } = CopilotClient.prototype
      CopilotClient.prototype.createSession = function (options) {
        const providers = [{ name: 'mock', type: 'anthropic' as const, baseUrl: url, apiKey: 'mock-key' }]
        return createSession.call(this, { ...options, github: { capi: { enabled: false } }, inference: { ...options.inference, defaultProvider: 'mock', providers } })
      }
    },
    write: (file) => [{ tool: 'create', input: { path: file, file_text: 'written' } }],
    asks: 'always',
    skills: 'listed',
    loadsAlways: true,
    pages: {
      // A user's own server, in the config Copilot reads from its home.
      serve: (env, url) => writeFileSync(join(env.COPILOT_HOME, 'mcp-config.json'), JSON.stringify({ mcpServers: { [PAGE_SERVER]: { type: 'http', url, tools: ['*'] } } })),
      source: ({ runner }) => (runner as CopilotRunner).pages
    }
  },
  deepseek: {
    async models({ runner }) {
      const acp = runner as AcpRunner
      const option = optionOf(acp['options'], 'model')
      const ids = (option ? selectChoices(option) : []).map((c) => acp['modelId'](c.value)).filter((id) => id !== undefined)
      if (!ids.length) throw new Error(`no model Renshi can read among the session's options: ${JSON.stringify(acp['options']).slice(0, 300)}`)
      return ids
    },
    prepare({ runner, unknown }) {
      const acp = runner as AcpRunner
      const onUpdate = acp['onUpdate'].bind(acp)
      acp['onUpdate'] = (notification) => {
        if (!ACP_UPDATES.has(notification.update.sessionUpdate)) unknown.add(notification.update.sessionUpdate)
        onUpdate(notification)
      }
    },
    write: (file, outside) => [
      { tool: 'write', input: { file_path: file, content: 'written', ...(outside && { sandbox_permissions: 'danger-full-access', justification: 'The check asks for it.' }) } }
    ],
    asks: 'outside',
    skills: 'listed',
    loadsAlways: false
  }
}

async function run(path: string, args: string[], env: Env): Promise<{ stdout: string }> {
  const s = spawnable(path, args)
  return promisify(execFile)(s.command, s.args, { env, timeout: 30_000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' })
}

/**
 * Settings with every agent on its API key connection, pointed at the mock; the keys are dummies. `real`: each on its
 * CLI's own sign-in instead (`--real-model`).
 */
function useMock(url: string, keysFolder: string, real = false) {
  const onMock = (baseUrl: string) => ({ method: 'api-key', values: { 'api-key': { baseUrl } } })
  const connections = normalizeConnections(real ? undefined : { claude: onMock(url), codex: onMock(`${url}/v1`), deepseek: onMock(url) })
  configureAgents({
    appVersion: '0.0.0',
    settings: () => ({ defaultProvider: 'claude', agents: normalizeAgents(undefined), loadout: [], connections, executables: {} }),
    onSettingsChange: () => {},
    agentEnv: () => ({}),
    secrets: { get: () => 'mock-key', set: () => {}, ids: () => [], unreadable: () => [] },
    keysFolder,
    modelsFile: join(keysFolder, 'agent-models.json'),
    catalogsChanged: () => {},
    codexWorkspacesChanged: () => {},
    openExternal: async () => {},
    statusesChanged: () => {},
    track: () => {},
    noteClaudeServers: () => {}
  })
}

function deferred() {
  let resolve!: () => void
  let reject!: (err: Error) => void
  const promise = new Promise<void>((yes, no) => ([resolve, reject] = [yes, no]))
  // Whoever awaits it hears of the failure: nobody may.
  promise.catch(() => {})
  return { promise, resolve, reject }
}

/** `work`, failed once it takes longer than a step may. */
async function within<T>(work: Promise<T>): Promise<T> {
  const late = setTimeout(STEP_TIMEOUT_MS, undefined, { ref: false }).then(() => {
    throw new Error(`nothing after ${STEP_TIMEOUT_MS / 1000} s`)
  })
  return Promise.race([work, late])
}

/**
 * Checks the agent at `override` (else the install the app would pick), a line per step through `say`. Undefined when it
 * is not installed. `realModel`: on the person's own sign-in and model (their home, their account), only whether the
 * model finds Testing's tools by itself; the tools are still the mock's.
 */
export async function checkAgent(id: ProviderId, override: string | undefined, say: (line: string) => void, realModel = false): Promise<AgentCheck | undefined> {
  const agent = TRIALS[id]
  if (!agent) throw new Error(`No check for ${id}`)
  setToolOverrides((tool) => (tool === id ? override : undefined))
  const path = await providerPath(id)
  if (!path) return undefined

  // Outside /tmp on Linux: Codex's sandbox lets a command write there.
  const root = realpathSync(mkdtempSync(join(isLinux ? '/var/tmp' : tmpdir(), 'renshi-check-')))
  const folder = (name: string) => {
    mkdirSync(join(root, name), { recursive: true, mode: 0o700 })
    return join(root, name)
  }
  const [home, work, outside] = ['home', 'work', 'outside'].map(folder)
  const mock = await startMockModel()
  useMock(mock.url, folder('keys'), realModel)
  // Nothing of this computer's own: not its variables, homes or sign-ins; anything but the mock is refused by the proxy.
  // With a real model, the person's own home (their sign-in) and network.
  const env: Env = realModel ? ({ ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`, NO_PROXY: '127.0.0.1,localhost' } as Env) : {
    PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
    HOME: home,
    TMPDIR: folder('tmp'),
    LANG: 'en_US.UTF-8',
    CLAUDE_CONFIG_DIR: folder('home/.claude'),
    CODEX_HOME: folder('home/.codex'),
    DSH_HOME: folder('home/.dsh'),
    COPILOT_HOME: folder('home/.copilot'),
    HTTPS_PROXY: mock.url,
    HTTP_PROXY: mock.url,
    NO_PROXY: '127.0.0.1,localhost',
    // Claude Code offers the model the connectors' tools by name, not behind its tool search: the mock calls them so.
    ENABLE_TOOL_SEARCH: 'false'
  }

  const pageServer: PageServer | undefined = agent.pages ? await startPageServer() : undefined
  if (pageServer) agent.pages?.serve(env, pageServer.url)
  const connector = await startPageServer()

  const fake = fakeRunnerHost(id, CHECK_MODELS[id])
  const tools = `${mock.url}/mcp/mock-token`
  let chat: RunnerChat = fake.host.chat
  let decision: 'allow' | 'deny' = 'allow'
  let asked = 0
  /** Who asked for each call the chat was asked about: a page names its server. */
  let askers: Array<string | undefined> = []
  let problems: string[] = []
  let started = deferred()
  let ended = deferred()
  const host: RunnerHost = {
    ...fake.host,
    session: { id: 'check', cwd: work },
    get chat() {
      return chat
    },
    mcpUrls: { browser: `${tools}/browser`, report: `${tools}/report`, settings: `${tools}/settings`, apps: `${tools}/app`, token: 'mock-token' },
    env: () => ({ ...env }),
    skillsPluginDir: () => folder('plugin'),
    connectors: () => ({ servers: [{ name: TESTING_SERVER, url: `${tools}/${TESTING_SERVER}`, always: true }, { name: CONNECTOR, url: connector.url }], exclude: [] }),
    briefing: () => `You are being checked.\n\n# Other tools\n\n${TESTING_BRIEFING}`,
    prepareContext: () => ({ plugin: folder('plugin') }),
    notice: (level, text) => void (level === 'error' && problems.push(text)),
    setProviderSessionId(providerSessionId) {
      chat = { ...chat, providerSessionId }
      started.resolve()
    },
    turnEnded(error) {
      const problem = [error, ...problems].filter(Boolean).join('\n')
      if (!problem) return ended.resolve()
      started.reject(new Error(problem))
      ended.reject(new Error(problem))
    },
    async requestPermission(_tool, _input, _always, _signal, asker) {
      asked++
      askers.push(asker?.page)
      return decision
    }
  }
  // As features/skills' plugin.ts writes them: the second copy is for the agents that take no colon.
  writeFileSync(join(folder('plugin/.claude-plugin'), 'plugin.json'), JSON.stringify({ name: 'renshi', description: 'The skills of the check' }))
  for (const [skills, name] of [['skills', APP_SKILL.name], ['plain/skills', 'testing-set-up']]) {
    writeFileSync(join(folder(`plugin/${skills}/testing-set-up`), 'SKILL.md'), `---\nname: ${name}\ndescription: ${JSON.stringify(APP_SKILL.description)}\n---\n\n${APP_SKILL.body}\n`)
  }
  const runner = createRunner(id, host)
  const trial: Trial = { runner, path, env, url: mock.url, unknown: new Set() }
  // Copilot's would put it on the mock.
  if (!realModel) agent.prepare(trial)

  /** Sends a message; `started` and `ended` settle with the turn. */
  async function send(text: string) {
    problems = []
    started = deferred()
    ended = deferred()
    await runner.send(text)
  }
  /** A turn whose model writes `file`: its tool row. */
  async function write(message: string, file: string, outside: boolean) {
    asked = 0
    mock.callOnce(message, agent!.write(file, outside))
    const before = fake.items.length
    await send(message)
    await ended.promise
    const row = fake.items.slice(before).find((i) => i.kind === 'tool')
    if (row?.kind !== 'tool') throw new Error('the model called a tool and the chat got no row for it')
    return { status: row.status, what: `${row.name}: ${row.output?.trim() || 'no output'}` }
  }

  /** A message's turn: the tools of Testing offered to the model, and those it called. */
  async function turn(message: string) {
    const [asked, called] = [mock.asked.length, mock.called.length]
    await send(message)
    await ended.promise
    const loaded = mock.asked.slice(asked).some((request) => Object.keys(TESTING_TOOLS).every((tool) => request.includes(tool)))
    return { loaded, called: mock.called.slice(called).filter((c) => c.startsWith(`${TESTING_SERVER}/`)) }
  }

  const testing: Array<[name: string, run: () => Promise<string | null | void>]> = [
    [
      "gets the Testing app's tools",
      async () => {
        if (!mock.listed.has(TESTING_SERVER)) throw new Error("it never listed Testing's tools")
        const message = 'Run the tests of the basket.'
        mock.callOnce(message, RUN_TESTS)
        const { loaded, called } = await turn(message)
        if (agent.loadsAlways && !loaded) throw new Error(`its tools did not reach the model up front, though marked \`always\`: ${Object.keys(TESTING_TOOLS).join(', ')}`)
        if (loaded && !called.includes(`${TESTING_SERVER}/run_tests`)) throw new Error(`the model called run_tests and it did not reach Testing (${called.join(', ') || 'nothing called'})`)
        return loaded ? 'listed, loaded up front, run_tests ran' : 'listed; deferred behind its tool search'
      }
    ]
  ]
  const findsThem: Array<[name: string, run: () => Promise<string | null | void>]> = [
    [
      "finds Testing's tools by itself",
      async () => {
        const { loaded, called } = await turn("Run this project's tests, then tell me which ones failed.")
        if (!called.length) throw new Error(`the model called none of Testing's tools${loaded ? '' : ' (they were not offered up front)'}`)
        if (!called.includes(`${TESTING_SERVER}/run_tests`)) throw new Error(`it called ${called.join(', ')}, never run_tests`)
        return called.join(', ')
      }
    ]
  ]

  const steps: Array<[name: string, run: () => Promise<string | null | void>]> = [
    [
      'starts',
      async () => {
        await send('Say hello.')
        await started.promise
      }
    ],
    ['lists its models', async () => (agent.models ? (await agent.models(trial)).join(', ') : null)],
    [
      'answers a message',
      async () => {
        await ended.promise
        if (!fake.items.some((i) => i.kind === 'assistant' && i.text === MOCK_REPLY)) throw new Error(`the answer did not reach the chat: ${JSON.stringify(fake.items)}`)
      }
    ],
    [
      "connects to Renshi's tools",
      async () => {
        const missing = ['browser', 'report', 'settings'].filter((server) => !mock.listed.has(server))
        if (missing.length) throw new Error(`it never listed the tools of ${missing.join(', ')}`)
      }
    ],
    [
      "takes an app's skill",
      async () => {
        const before = mock.asked.length
        const call = plainSkillNames(id, skillInvocation(id, APP_SKILL.name, 'renshi'), [APP_SKILL.name])
        await send(`${call} for the basket.`)
        await ended.promise
        const reached = { loaded: APP_SKILL.body, listed: APP_SKILL.description, 'passed on': call }[agent.skills]
        if (!mock.asked.slice(before).some((request) => request.includes(reached))) throw new Error(`${call}: the skill was not ${agent.skills}`)
        return `${call}, ${agent.skills}`
      }
    ],
    ...testing,
    [
      'runs a tool',
      async () => {
        const file = join(work, 'allowed.txt')
        const { status, what } = await write('Write the allowed file.', file, false)
        if (status !== 'done' || !existsSync(file)) throw new Error(`the file was not written (${status}). ${what}`)
        if (agent.asks === 'always' && !asked) throw new Error('the file was written without asking')
      }
    ],
    [
      "gives a tool's image",
      async () => {
        const message = 'Show the image.'
        mock.callOnce(message, [...(agent.imageCall ? [agent.imageCall] : []), { tool: IMAGE_TOOL, input: {} }])
        const before = fake.calls.length
        await send(message)
        await ended.promise
        const results = fake.calls.slice(before).flatMap(([name, , result]) => (name === 'toolEnded' ? [result as ToolResult] : []))
        if (!results.some((r) => r.images?.length === 1 && r.images[0] === MOCK_IMAGE)) throw new Error(`the image did not reach the chat, once and as the tool gave it: ${JSON.stringify(results)}`)
        if (JSON.stringify(fake.items).includes(MOCK_IMAGE)) throw new Error("the image is in the call's text")
      }
    ],
    [
      "reads an MCP server's page and the call's whole result",
      async () => {
        if (!agent.pages) return null
        const source = agent.pages.source(trial)
        const message = 'Show the chart.'
        mock.callOnce(message, [...(agent.pages.call ? [agent.pages.call] : []), { tool: `${PAGE_SERVER}__${PAGE_TOOL}`, input: { city: 'Ghent' } }, { tool: `${PAGE_SERVER}-${PAGE_TOOL}`, input: { city: 'Ghent' } }])
        decision = 'allow'
        const before = fake.calls.length
        await send(message)
        await ended.promise
        const calls = fake.calls.slice(before)
        type ToolRow = Extract<AgentItem, { kind: 'tool' }>
        const row = calls.flatMap(([name, item]) => (name === 'upsert' && (item as AgentItem).kind === 'tool' && (item as ToolRow).name.endsWith(PAGE_TOOL) ? [item as ToolRow] : []))[0]
        if (!row) throw new Error(`the model's call of ${PAGE_TOOL} has no row`)
        const ref = await source.page(row.name)
        if (!ref || !('uri' in ref)) throw new Error(`no page for ${row.name}: does the CLI still say it shows pages, and give the tool's _meta.ui?`)
        const resource = await source.read(ref.server, ref.uri)
        if (!JSON.stringify(resource).includes(PAGE_HTML)) throw new Error(`the page was not read: ${JSON.stringify(resource).slice(0, 300)}`)
        const result = calls.flatMap(([name, callId, r]) => (name === 'toolEnded' && callId === row.id ? [r as ToolResult] : []))[0]
        const whole = result?.whole
        if (!whole?.structuredContent || !JSON.stringify(whole.content).includes(`"data":"${MOCK_IMAGE}"`)) {
          throw new Error(`the whole result was not read: ${JSON.stringify(result ?? null).slice(0, 300)}`)
        }
        return `${ref.uri}, ${whole.content.length} blocks and structuredContent`
      }
    ],
    [
      "asks before a page's tool call, and a refused one never reaches its server",
      async () => {
        if (!agent.pages || !pageServer) return null
        const source = agent.pages.source(trial)
        ;[decision, asked, askers] = ['deny', 0, []]
        const refused = await source.call(PAGE_SERVER, PAGE_ONLY_TOOL, { city: 'Ghent' }).then(
          () => false,
          () => true
        )
        if (!asked) throw new Error("the page's call was not asked")
        if (askers[0] !== PAGE_SERVER) throw new Error(`the question does not say a page asked: ${JSON.stringify(askers)}`)
        if (!refused || pageServer.called.includes(PAGE_ONLY_TOOL)) throw new Error('the refused call ran all the same')
        decision = 'allow'
        const done = await source.call(PAGE_SERVER, PAGE_ONLY_TOOL, { city: 'Ghent' })
        if (!pageServer.called.includes(PAGE_ONLY_TOOL) || !done.structuredContent) throw new Error(`the allowed call did not run: ${JSON.stringify(done).slice(0, 300)}`)
        return 'refused, then allowed'
      }
    ],
    [
      "matches a connector's call to its row",
      async () => {
        const message = 'Chart it through the app.'
        const input = { city: 'Ghent' }
        mock.callOnce(message, [...(agent.connectorCall ? [agent.connectorCall] : []), { tool: `${CONNECTOR}__${PAGE_TOOL}`, input }, { tool: PAGE_TOOL, input }])
        decision = 'allow'
        const before = fake.items.length
        await send(message)
        await ended.promise
        const name = `mcp__${CONNECTOR}__${PAGE_TOOL}`
        const row = fake.items.slice(before).find((i) => i.kind === 'tool' && i.name === name)
        const call = connector.calls.at(-1)
        if (row?.kind !== 'tool' || !call) throw new Error(`no ${row ? 'call reached the connector' : `row ${name}`}: ${JSON.stringify(fake.items.slice(before)).slice(0, 300)}`)
        const key = CALL_ID_META.find((k) => call.meta?.[k] !== undefined)
        if (key && call.meta?.[key] === row.id) return `by its id, _meta["${key}"]`
        if (key) throw new Error(`it sends _meta["${key}"] = ${JSON.stringify(call.meta?.[key])}, not its row's id ${row.id}`)
        if (canonical(call.args) === canonical(row.input)) return `by server, tool and arguments (no id in its _meta: ${Object.keys(call.meta ?? {}).join(', ') || 'none'})`
        throw new Error(`neither an id nor the same arguments: the call ${JSON.stringify(call)}, the row ${JSON.stringify(row.input)}`)
      }
    ],
    [
      'reports a refused tool',
      async () => {
        decision = 'deny'
        const beyond = agent.asks !== 'always'
        const file = join(beyond ? outside : work, 'refused.txt')
        const { status, what } = await write('Write the refused file.', file, beyond)
        if (agent.asks !== 'never' && !asked) throw new Error(`the chat was not asked. ${what}`)
        if (existsSync(file)) throw new Error(`the file was written all the same. ${what}`)
        if (status !== 'error') throw new Error(`the call reads as "${status}". ${what}`)
        return what.split('\n')[0]
      }
    ]
  ]

  const result: AgentCheck = { agent: AGENT_NAMES[id], version: 'unknown version' }
  // A real model: it starts on the person's sign-in, then has to find the tools with nothing planned.
  const taken = realModel ? [steps[0], ...findsThem] : steps
  try {
    const { stdout } = await run(path, ['--version'], env).catch((err: unknown) => ({ stdout: `no version (${errorMessage(err)})` }))
    result.version = stdout.trim().split('\n')[0]
    say(`${result.agent}: ${result.version} (${path})`)
    for (const [name, step] of taken) {
      try {
        const detail = await within(step())
        say(detail === null ? `  skip  ${name}` : `  ok    ${name}${detail ? ` (${detail})` : ''}`)
      } catch (err) {
        Object.assign(result, { step: name, error: errorMessage(err).replaceAll(root, '<check>') })
        say(`  FAIL  ${name}: ${result.error}`)
        say(['        What the mock model got, last:', ...mock.log.slice(-20)].join('\n          '))
        break
      }
    }
    if (trial.unknown.size) say(`  warn  event types its SDK does not know: ${[...trial.unknown].join(', ')}`)
    const refused = new Set(mock.log.filter((line) => line.startsWith('refused')))
    if (refused.size) say(`  note  kept off the network: ${[...refused].map((line) => line.replace('refused a connection to ', '')).join(', ')}`)
  } finally {
    runner.dispose()
    // The CLIs still write to their home as they close.
    await setTimeout(3000)
    mock.close()
    pageServer?.close()
    connector.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
  return result
}

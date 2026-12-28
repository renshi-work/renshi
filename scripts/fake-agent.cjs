// The agent CLIs pnpm try gives the app (scripts/app-launch.cjs `fakeAgents`), so a check never talks to a real agent:
// `node fake-agent.cjs <claude|codex|copilot|deepseek> ...args`. Each answers `--version` (99.0.0, newer than any real
// install) and says it is signed in. A message gets a canned reply ($RENSHI_TRY_REPLY, else the line below): Claude Code,
// Codex and Copilot speak their SDK's protocol, so a chat on them shows the reply and ends its turn; DeepSeek prints the
// reply and exits (its chats end with an error). A Claude Code message starting `try-tools:` followed by a JSON array of
// `{ server, tool, args }` calls those tools on the chat's MCP servers instead, and replies with what they returned. A `try-reply.md` in the folder it works in is
// its next reply, once: an answer with links (the variables it asks for) keeps the message short.
// A `try-calls.json` there is tool calls Claude Code shows first, once, though none runs: an array of
// `{ name, input, text, images, parent, ms }`, each ending after `ms` with that text and those images (files' paths),
// under the subagent's call `parent` (its place in the array); `result`: the whole MCP result Claude Code reports beside it
// (`tool_use_result`), what a server's page is sent. With `server` (one of the chat's MCP servers, an app's connector) and
// `tool`, the call runs there, its answer the result: Claude Code sends its id (`_meta['claudecode/toolUseId']`), as the real
// one; Codex reads `try-calls.json` too, for such calls only, and sends none.
// Copilot and Codex show that file's MCP calls (`mcp__<server>__<tool>`) too, as calls that ran.
// The tools each MCP server listed go to `try-listed.log` there, a JSON line `{ server, tools }` per listing.
// A `try-pages.json` there (read at each request, kept) gives Claude Code's servers that ship pages (MCP Apps), and
// Copilot's and Codex's (which run a page's calls without asking, as the real ones do):
//   servers: statuses as `mcpServerStatus()` reports them, tools with `_meta.ui.resourceUri`; resources: by `ui://` address,
//   what `readMcpResource` gives (`{ mimeType, text, _meta }`); calls: by tool name, what a page's `mcp_call` returns;
//   capabilities: what `init` says it does (else all four of MCP Apps). A page's call asks the app first (`can_use_tool`),
//   and each read and call that ran is a line of `try-page-calls.log` there.
// The user's own MCP servers come from the JSON file $RENSHI_TRY_MCP, read at each request so a check can change it:
//   claude: Claude Code's statuses (`mcpServerStatus()`); the chat's own servers are added, connected
//   codex: the entries of `codex mcp list --json`; codexCalls: `{ server, error? }`, a call each turn makes
//   authUrl: the sign-in page both give; reconnectMs: how long Claude Code takes to reconnect one
// How Claude Code, Codex and Copilot answer for their models comes from the JSON file $RENSHI_TRY_MODELS, read at each
// question (the kit's `models()` writes it): `{ claude?, codex?, copilot?: { delayMs?, error?, fullAccess?, long? } }`,
// an answer `delayMs` late, a failure in `error`'s words, Codex's policy without Full access (`fullAccess: false`), a
// model with a long name and description (`long`).
// What Claude Code, Codex and Copilot are sent goes to the file $RENSHI_TRY_PROMPTS names, a JSON line per user message:
// `{ agent, text, systemAppend? }`, `systemAppend` the text Claude Code's system prompt was given (the question that names
// a session is left out: it is no chat's).
const { randomUUID } = require('crypto')
const fs = require('fs')
const os = require('os')
const readline = require('readline')

const REPLY = process.env.RENSHI_TRY_REPLY || 'A canned reply from the fake agent of pnpm try.'
const [agent, ...args] = process.argv.slice(2)
// Codex's settings for one run come before its command.
while (agent === 'codex' && args[0] === '-c') args.splice(0, 2)
/** The user's MCP servers now; none without the file. */
const mcp = () => {
  try {
    return JSON.parse(fs.readFileSync(process.env.RENSHI_TRY_MCP, 'utf8'))
  } catch {
    return {}
  }
}
/** Notes a user message in $RENSHI_TRY_PROMPTS, unless it only names a session (asked in the temporary folder: agents/main/title.ts). */
const record = (text, systemAppend) => {
  if (!process.env.RENSHI_TRY_PROMPTS) return
  const at = args.indexOf('--cd')
  if (fs.realpathSync(at >= 0 ? args[at + 1] : process.cwd()) === fs.realpathSync(os.tmpdir())) return
  fs.appendFileSync(process.env.RENSHI_TRY_PROMPTS, JSON.stringify({ agent, text, ...(systemAppend && { systemAppend }) }) + '\n')
}
/** The value of an option of this run, given as `--name value` or `--name=value` (the Claude Agent SDK writes both). */
const option = (name) => {
  const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`))
  if (at >= 0) return args[at] === name ? args[at + 1] : args[at].slice(name.length + 1)
}
const say = (message) => process.stdout.write(JSON.stringify(message) + '\n')
/** How this agent answers for its models now (`$RENSHI_TRY_MODELS`); nothing special without the file. */
const modelsTry = () => {
  try {
    return JSON.parse(fs.readFileSync(process.env.RENSHI_TRY_MODELS, 'utf8'))[agent] ?? {}
  } catch {
    return {}
  }
}
/** Waits as `try-models.json` says, then fails in its words or gives `models`. */
async function modelsAnswer(models) {
  const how = modelsTry()
  if (how.delayMs) await new Promise((done) => setTimeout(done, how.delayMs))
  if (how.error) throw new Error(how.error)
  return models
}
const LONG = {
  name: 'An exceptionally long model name a gateway might give its deployment',
  description: 'A description long enough to wrap in the picker and be cut past its third line there, so its whole text shows in a tooltip after a second: deployments name themselves at length.'
}

if (args[0] === '--version') {
  console.log({ claude: '99.0.0 (Claude Code)', codex: 'codex-cli 99.0.0', copilot: '99.0.0', deepseek: 'dsh 99.0.0' }[agent] ?? '99.0.0')
} else if (agent === 'claude' && args[0] === 'auth') {
  say({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'try@example.invalid' })
} else if (agent === 'claude') {
  claudeStream()
} else if (agent === 'codex' && args[0] === 'exec') {
  codexExec()
} else if (agent === 'codex' && args[0] === 'mcp' && args[1] === 'list') {
  say(mcp().codex ?? [])
} else if (agent === 'codex' && args[0] === 'mcp' && args[1] === 'login') {
  codexLogin()
} else if (agent === 'codex' && args[0] === 'app-server') {
  codexAppServer()
} else if (agent === 'copilot' && args.includes('--headless')) {
  copilotServer()
} else {
  console.log(REPLY)
}

/**
 * Claude Code's `--input-format stream-json` as the Agent SDK drives it: every control request answered with success,
 * every user message with the session's init (once), the reply and a successful result. A resumed conversation keeps its
 * id, as the real one: under another, the app takes it for a new conversation that just got its briefing.
 */
function claudeStream() {
  const session = option('--resume') || randomUUID()
  let started = false
  // Some of Claude Code's models, as it lists them.
  const efforts = { supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'], supportsAutoMode: true }
  const MODELS = [
    { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: 'Opus 5.5 · Most capable for complex work', ...efforts, supportsFastMode: true },
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus', description: 'Opus 5.5 · Most capable for complex work', ...efforts, supportsFastMode: true },
    { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet', description: 'Sonnet 5.5 · Best for everyday tasks', ...efforts },
    { value: 'haiku', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku', description: 'Haiku 4.5 · Fastest for quick answers' }
  ]
  const models = () => (modelsTry().long ? [...MODELS, { value: 'long-deployment', displayName: LONG.name, description: LONG.description }] : MODELS)
  let servers = {}
  /** Stop, while `showCalls` waits. */
  let interrupt = () => {}
  // The briefing: on the command line, else in the SDK's initialize request.
  let systemAppend = option('--append-system-prompt')
  // One message at a time, in order: a tool call takes a while.
  let queue = Promise.resolve()
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.type === 'control_request') {
      if (message.request?.subtype === 'interrupt') interrupt()
      if (message.request?.subtype === 'initialize') systemAppend = message.request.appendSystemPrompt ?? systemAppend
      // The chat's MCP servers come with initialize (`mcpServersDelivery: 'initialize'`).
      if (message.request?.subtype === 'initialize' && message.request.mcpServers) {
        servers = message.request.mcpServers
        // As the real one: it asks each for its tools as it starts.
        for (const [name, server] of Object.entries(servers)) void listTools(server.url, server.headers, name)
      }
      const { claude = [], authUrl, reconnectMs } = mcp()
      if (message.request?.subtype === 'mcp_reconnect' && reconnectMs) await new Promise((done) => setTimeout(done, reconnectMs))
      const paged = tryPages().servers ?? []
      const given = Object.keys(servers).filter((name) => !claude.some((s) => s.name === name))
      const mcpServers = [...claude, ...paged, ...given.map((name) => ({ name, status: 'connected', source: 'dynamic', tools: [] }))]
      if (message.request?.subtype === 'mcp_read_resource') return readResource(message)
      if (message.request?.subtype === 'mcp_call') return void pageCall(message)
      // Initialize: what the SDK checks before it sends a prompt (that the servers, hooks and settings it sent were read).
      const applied = { hooks_applied: true, hook_on_failure_supported: true, plugins_applied: true, managed_settings_applied: true, mcp_servers_applied: true, code_running_mcp_tools_applied: true }
      if (message.request?.subtype === 'initialize') {
        try {
          await modelsAnswer()
        } catch (err) {
          return say({ type: 'control_response', response: { subtype: 'error', request_id: message.request_id, error: err.message } })
        }
      }
      const response = { ...applied, claude_code_version: '99.0.0', commands: [], agents: [], models: models(), mcpServers, ...(authUrl && { authUrl }), account: {}, output_style: 'default', available_output_styles: ['default'] }
      say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response } })
    } else if (message.type === 'user') {
      queue = queue.then(() => answer(message))
    } else if (message.type === 'control_response') {
      // The app's answer to a question of ours (a page's call: may it run?).
      asking.get(message.response?.request_id)?.(message.response)
      asking.delete(message.response?.request_id)
    }
  })

  /** Questions to the app waiting for its answer, by request id. */
  const asking = new Map()
  const fail = (message, error) => say({ type: 'control_response', response: { subtype: 'error', request_id: message.request_id, error } })

  /** `readMcpResource`: the page `try-pages.json` has at that address. */
  function readResource(message) {
    const { serverName, uri } = message.request
    const resource = (tryPages().resources ?? {})[uri]
    if (!resource) return fail(message, `No resource ${uri} on ${serverName}`)
    fs.appendFileSync('try-page-calls.log', JSON.stringify({ read: uri }) + '\n')
    say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: { contents: [{ uri, ...resource }] } } })
  }

  /** A page's tool call: asked of the app as the real one does (`check_permissions`), then answered from `try-pages.json`. */
  async function pageCall(message) {
    const { tool, arguments: input = {}, check_permissions: check } = message.request
    if (check) {
      const request_id = `ask_${randomUUID()}`
      const answer = new Promise((done) => asking.set(request_id, done))
      say({ type: 'control_request', request_id, request: { subtype: 'can_use_tool', tool_name: tool, input, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: tool }], behavior: 'allow', destination: 'localSettings' }] } })
      const reply = await answer
      if (reply?.subtype !== 'success' || reply.response?.behavior !== 'allow') return fail(message, `The tool did not run: ${reply?.response?.message ?? 'denied'}`)
    }
    fs.appendFileSync('try-page-calls.log', JSON.stringify({ tool, input }) + '\n')
    const name = tool.split('__').at(-1)
    const result = (tryPages().calls ?? {})[name] ?? { content: [{ type: 'text', text: `Called ${name}` }] }
    say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: result } })
  }

  // The mode the SDK started it in (`--permission-mode`), as the real CLI reports it.
  const permissionMode = option('--permission-mode') || 'default'

  /** Tool calls that never ran, with the results they are given; true once Stop cut them off. */
  async function showCalls(calls) {
    const ids = calls.map(() => `toolu_${randomUUID()}`)
    let stopped = false
    const stop = new Promise((done) => (interrupt = () => done((stopped = true))))
    for (const [i, call] of calls.entries()) {
      const { input = {}, text, images = [], parent, ms = 0, server, tool } = call
      const name = server ? `mcp__${server}__${tool}` : call.name
      const under = { session_id: session, parent_tool_use_id: ids[parent] ?? null }
      say({ type: 'assistant', ...under, uuid: randomUUID(), message: { id: randomUUID(), type: 'message', role: 'assistant', model: 'fake', content: [{ type: 'tool_use', id: ids[i], name, input }], stop_reason: 'tool_use' } })
      await Promise.race([stop, new Promise((done) => setTimeout(done, ms))])
      if (stopped) return true
      const answer = server && (await callOn(servers[server]?.url, tool, input, { 'claudecode/toolUseId': ids[i] }))
      const result = answer || call.result
      const content = answer
        ? anthropicBlocks(answer.content)
        : [...(text ? [{ type: 'text', text }] : []), ...images.map((file) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: fs.readFileSync(file, 'base64') } }))]
      say({ type: 'user', ...under, uuid: randomUUID(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: ids[i], content, ...(answer?.isError && { is_error: true }) }] }, ...(result && { tool_use_result: result }) })
    }
  }

  async function answer(message) {
    if (!started) {
      started = true
      const capabilities = tryPages().capabilities ?? ['mcp_tool_ui_meta_v1', 'mcp_read_resource_v1', 'mcp_call_check_permissions_v1', 'mcp_call_result_not_for_model_v1']
      say({ type: 'system', subtype: 'init', session_id: session, uuid: randomUUID(), cwd: process.cwd(), model: 'fake', permissionMode, tools: [], mcp_servers: [], slash_commands: [], terminal_slash_commands: [], apiKeySource: 'none', capabilities })
    }
    const content = message.message?.content
    const text = typeof content === 'string' ? content : (content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    record(text, systemAppend)
    const stopped = await showCalls(JSON.parse(taken('try-calls.json') ?? '[]'))
    // The prompt may come after the briefing's notes: the command is its last `try-tools:` line onwards.
    const at = text.lastIndexOf('try-tools:')
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    // Each call is told as Claude Code tells it, so the chat shows its row: the call, then its result.
    const told = {
      called: (id, name, input) => say({ type: 'assistant', session_id: session, uuid: randomUUID(), parent_tool_use_id: null, message: { id: randomUUID(), type: 'message', role: 'assistant', model: 'fake', content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use', usage } }),
      ended: (id, text, isError) => say({ type: 'user', session_id: session, uuid: randomUUID(), parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error: isError }] } })
    }
    const reply = stopped ? '' : at < 0 ? (taken('try-reply.md') ?? REPLY) : await callTools(servers, text.slice(at + 'try-tools:'.length), told)
    if (!stopped) say({ type: 'assistant', session_id: session, uuid: randomUUID(), parent_tool_use_id: null, message: { id: randomUUID(), type: 'message', role: 'assistant', model: 'fake', content: [{ type: 'text', text: reply }], stop_reason: 'end_turn', usage } })
    say({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: session, uuid: randomUUID(), duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage, modelUsage: {}, permission_denials: [] })
  }
}

/** The folder it works in: Codex's `--cd`, else where it runs. */
const workDir = () => (args.includes('--cd') ? args[args.indexOf('--cd') + 1] : process.cwd())

/** Asks one of the chat's MCP servers for its tools, as an agent does at its start; what it listed goes to `try-listed.log`. */
async function listTools(url, headers, server) {
  if (!url) return
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
  const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
  const client = new Client({ name: 'fake-agent', version: '99.0.0' })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
    const { tools } = await client.listTools()
    if (server) fs.appendFileSync(require('path').join(workDir(), 'try-listed.log'), JSON.stringify({ server, tools: tools.map((t) => t.name) }) + '\n')
  } catch {
    // Refused: the app knows.
  }
  await client.close().catch(() => {})
}

/** One call of a tool of the MCP server at `url`, with `_meta` as the agent sends it; its result, or one that says it failed. */
async function callOn(url, tool, args, meta, headers) {
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
  const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
  const client = new Client({ name: 'fake-agent', version: '99.0.0' })
  try {
    if (!url) throw new Error('no such MCP server in this chat')
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
    return await client.callTool({ name: tool, arguments: args, ...(meta && { _meta: meta }) }, undefined, { timeout: 120_000 })
  } catch (e) {
    return { content: [{ type: 'text', text: String(e.message || e) }], isError: true }
  } finally {
    await client.close().catch(() => {})
  }
}

/** MCP's content as Anthropic's blocks in a `tool_result`. */
const anthropicBlocks = (content = []) =>
  content.flatMap((c) => (c.type === 'text' ? [{ type: 'text', text: c.text }] : c.type === 'image' ? [{ type: 'image', source: { type: 'base64', media_type: c.mimeType, data: c.data } }] : []))

/** The servers with pages of `try-pages.json` in the folder it works in; nothing without it. */
function tryPages() {
  try {
    return JSON.parse(fs.readFileSync('try-pages.json', 'utf8'))
  } catch {
    return {}
  }
}

/** A file of the folder it works in, removed as it is read, so it counts for one message; undefined without it. */
function taken(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    fs.rmSync(file)
    return text
  } catch {
    return undefined
  }
}

/** Calls each `{ server, tool, args }` of the JSON array in order, through the MCP SDK's client; their text under a heading each. */
async function callTools(servers, json, told) {
  let calls
  try {
    calls = JSON.parse(json)
  } catch (e) {
    return `try-tools: not a JSON array (${e.message})`
  }
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
  const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
  const clients = {}
  const parts = []
  for (const { server, tool, args } of calls) {
    try {
      if (!clients[server]) {
        const url = servers[server]?.url
        if (!url) throw new Error(`no MCP server ${server} (the chat has ${Object.keys(servers).join(', ') || 'none'})`)
        const client = new Client({ name: 'fake-agent', version: '99.0.0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(url)))
        clients[server] = client
      }
      const id = `toolu_${randomUUID().replace(/-/g, '')}`
      told.called(id, `mcp__${server}__${tool}`, args ?? {})
      const result = await clients[server].callTool({ name: tool, arguments: args ?? {} }, undefined, { timeout: 60_000 }).catch((e) => ({ content: [{ type: 'text', text: e.message || String(e) }], isError: true }))
      const text = (result.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
      told.ended(id, text, !!result.isError)
      parts.push(`## ${tool}${result.isError ? ' (error)' : ''}\n${text}`)
    } catch (e) {
      parts.push(`## ${tool} (error)\n${e.message || e}`)
    }
  }
  for (const client of Object.values(clients)) await client.close().catch(() => {})
  return parts.join('\n\n')
}

/**
 * `codex exec --experimental-json` as the Codex SDK drives it: the prompt on stdin, the turn's events on stdout. A process
 * per turn: `resume <id>` goes on with that thread, anything else starts one.
 */
function codexExec() {
  const resumeAt = args.indexOf('resume')
  const thread = (resumeAt >= 0 && args[resumeAt + 1]) || randomUUID()
  const input = []
  process.stdin.on('data', (chunk) => input.push(chunk))
  process.stdin.on('end', async () => {
    // The SDK runs it where Renshi runs, the session's folder given as `--cd`: `try-*.json` are there.
    const cd = args.indexOf('--cd')
    if (cd >= 0) process.chdir(args[cd + 1])
    record(Buffer.concat(input).toString('utf8'))
    say({ type: 'thread.started', thread_id: thread })
    say({ type: 'turn.started' })
    // `try-calls.json`, read once: calls shown as ran, then those run on a chat's MCP server (with a `server`).
    const listed = JSON.parse(taken('try-calls.json') ?? '[]')
    for (const [i, call] of tryCalls(listed).entries()) {
      const item = { id: `try_${i}`, type: 'mcp_tool_call', server: call.server, tool: call.tool, arguments: call.input }
      say({ type: 'item.started', item: { ...item, status: 'in_progress' } })
      await new Promise((done) => setTimeout(done, call.ms))
      const result = call.result ?? { content: call.content }
      say({ type: 'item.completed', item: { ...item, status: 'completed', result: { content: result.content ?? [], structured_content: result.structuredContent ?? null, ...(result._meta && { _meta: result._meta }) } } })
    }
    // The chat's servers come in `--config mcp_servers.<name>…`, their token in a variable.
    const config = args.join('\n')
    const token = process.env[/bearer_token_env_var="([^"]+)"/.exec(config)?.[1]]
    const urls = Object.fromEntries([...config.matchAll(/^mcp_servers\.([\w-]+)\.url="([^"]+)"/gm)].map(([, name, url]) => [name, url]))
    const headers = token && { Authorization: `Bearer ${token}` }
    for (const [name, url] of Object.entries(urls)) await listTools(url, headers, name)
    const calls = listed.filter((c) => c.server)
    for (const [i, { server, tool, input = {}, ms = 0 }] of calls.entries()) {
      const item = { id: `mcp_${i}`, type: 'mcp_tool_call', server, tool, arguments: input }
      say({ type: 'item.started', item: { ...item, status: 'in_progress' } })
      await new Promise((done) => setTimeout(done, ms))
      const answer = await callOn(urls[server], tool, input, undefined, headers)
      say({ type: 'item.completed', item: { ...item, status: answer.isError ? 'failed' : 'completed', ...(answer.isError ? { error: { message: answer.content?.[0]?.text ?? 'failed' } } : { result: { content: answer.content, structured_content: answer.structuredContent ?? null } }) } })
    }
    ;(mcp().codexCalls ?? []).forEach(({ server, error }, i) =>
      say({ type: 'item.completed', item: { id: `call_${i}`, type: 'mcp_tool_call', server, tool: 'search', arguments: {}, status: error ? 'failed' : 'completed', ...(error ? { error: { message: error } } : { result: { content: [], structured_content: null } }) } })
    )
    say({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: taken('try-reply.md') ?? REPLY } })
    say({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } })
  })
}

/**
 * `codex app-server` for a chat's servers' pages (agents/main/codex-pages.ts), in the session's folder: the servers,
 * pages and a page's calls of `try-pages.json`, which it runs without asking, as the real one; Codex's plugins from
 * `$CODEX_HOME/try-plugins.json`. Anything else is refused.
 */
function codexAppServer() {
  const answers = {
    initialize: () => ({ userAgent: 'fake' }),
    'model/list': () => modelsAnswer({ data: codexModels(), nextCursor: null }),
    'configRequirements/read': () => ({ requirements: modelsTry().fullAccess === false ? { allowedSandboxModes: ['read-only', 'workspace-write'] } : null }),
    'mcpServerStatus/list': (p) => ({ data: pageServers().filter((s) => !p.serverName || s.name === p.serverName).map((s) => ({ name: s.name, tools: Object.fromEntries((s.tools ?? []).map((t) => [t.name, t])) })), nextCursor: null }),
    'mcpServer/resource/read': (p) => pageResource(p.uri),
    'thread/start': () => ({ thread: { id: randomUUID() } }),
    'mcpServer/tool/call': (p) => pageCalled(p.tool, p.arguments),
    // The plugins of $CODEX_HOME/try-plugins.json (what the real `plugin/installed` gives), else none.
    'plugin/installed': () => {
      try {
        return JSON.parse(fs.readFileSync(`${process.env.CODEX_HOME}/try-plugins.json`, 'utf8'))
      } catch {
        return { marketplaces: [] }
      }
    }
  }
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    const { id, method, params } = JSON.parse(line)
    if (id === undefined) return
    try {
      const answer = answers[method]
      if (!answer) throw new Error(`The fake Codex of pnpm try has no ${method}`)
      say({ id, result: await answer(params ?? {}) })
    } catch (err) {
      say({ id, error: { code: -32600, message: err.message } })
    }
  })
}

/** Some of Codex's models as its `model/list` gives them, with their efforts' and Fast's words. */
function codexModels() {
  const level = (reasoningEffort, description) => ({ reasoningEffort, description })
  const LEVELS = [
    level('low', 'Fast responses with lighter reasoning'),
    level('medium', 'Balances speed and reasoning depth for everyday tasks'),
    level('high', 'Greater reasoning depth for complex problems'),
    level('xhigh', 'Extra high reasoning depth for complex problems'),
    level('ultra', 'Maximum reasoning for the hardest, longest tasks')
  ]
  const fast = [{ id: 'priority', name: 'Fast', description: '1.5x faster, uses more of your plan' }]
  const model = (id, displayName, description, more = {}) => ({ id, model: id, displayName, description, hidden: false, supportedReasoningEfforts: LEVELS.slice(0, 4), defaultReasoningEffort: 'medium', isDefault: false, ...more })
  return [
    model('gpt-6.2-sol', 'GPT-6.2 Sol', 'Latest frontier agentic coding model.', { isDefault: true, supportedReasoningEfforts: LEVELS, serviceTiers: fast }),
    model('gpt-6.2-astra', 'GPT-6.2 Astra', 'Smaller, faster model for quick edits and questions.', { serviceTiers: fast }),
    model('gpt-6.1-sol', 'GPT-6.1 Sol', 'Previous frontier model, steady on long tasks.'),
    model('gpt-6.1-terra', 'GPT-6.1 Terra', 'Optimized for reading large codebases.', { supportedReasoningEfforts: [], defaultReasoningEffort: null }),
    ...(modelsTry().long ? [model('long-deployment', LONG.name, LONG.description)] : [])
  ]
}

/** `codex mcp login`: the address, then it waits for the user, signed in once the check changes the file. */
function codexLogin() {
  console.log(`Authorize by opening this URL in your browser:\n${mcp().authUrl}\n`)
  const before = JSON.stringify(mcp())
  setInterval(() => JSON.stringify(mcp()) !== before && process.exit(0), 200)
}

/**
 * Copilot's JSON-RPC on stdio as its SDK drives it: the handshake, who is signed in, its models and a session whose
 * message gets the reply after the MCP calls of `try-calls.json` (the `mcp__<server>__<tool>` ones), their tools'
 * `_meta.ui` and pages from `try-pages.json` (MCP Apps, when the session asked and COPILOT_MCP_APPS is set). Anything
 * else is refused.
 */
function copilotServer() {
  // Haiku takes no effort level, as Copilot lists it.
  const MODELS = ['claude-opus-5.5', 'claude-haiku-4.5', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6.1-terra'].map((id) =>
    id === 'claude-haiku-4.5'
      ? { id, name: id, capabilities: { supports: { vision: true, reasoningEffort: false }, limits: {} } }
      : { id, name: id, capabilities: { supports: { vision: true, reasoningEffort: true }, limits: {} }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium' }
  )
  let apps = false
  const answers = {
    connect: () => ({ ok: true, protocolVersion: 4, version: '99.0.0' }),
    'auth.getStatus': () => ({ isAuthenticated: true, authType: 'user', login: 'try' }),
    'models.list': () => modelsAnswer({ models: MODELS }),
    'mcp.discover': () => ({ servers: [] }),
    'session.create': (p) => opened(p, p.sessionId ?? randomUUID()),
    'session.resume': (p) => opened(p, p.sessionId),
    'session.skills.list': () => ({ skills: [] }),
    'session.mcp.list': () => ({ servers: pageServers().map((s) => ({ name: s.name, status: 'connected', source: 'user' })) }),
    'session.mcp.listTools': (p) => ({ tools: serverTools(p.serverName) }),
    'session.mcp.apps.readResource': (p) => (appsOn(), pageResource(p.uri)),
    'session.mcp.apps.listTools': (p) => (appsOn(), { tools: serverTools(p.serverName).filter((t) => !t._meta?.ui?.visibility || t._meta.ui.visibility.includes('app')) }),
    'session.mcp.apps.callTool': (p) => (appsOn(), pageCalled(p.toolName, p.arguments)),
    'session.sendAndWait': (p) => turn(p),
    'session.abort': () => ({}),
    'session.disconnect': () => ({}),
    'session.destroy': () => ({})
  }
  const appsOn = () => {
    if (!apps) throw new Error('MCP Apps are off in this session')
  }
  /** A session: the folder it works in is this process's, for `try-*.json`; MCP Apps on when asked and allowed. */
  function opened(params, sessionId) {
    if (params.workingDirectory) process.chdir(params.workingDirectory)
    apps = !!params.mcp?.enableApps && process.env.COPILOT_MCP_APPS === 'true'
    return { sessionId, workspacePath: process.cwd(), capabilities: { ui: { mcpApps: apps } } }
  }
  const send = (message) => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })
    process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }
  const event = (sessionId, type, data) => send({ method: 'session.event', params: { sessionId, event: { id: randomUUID(), timestamp: new Date().toISOString(), parentId: null, type, data } } })
  /** A message: its MCP calls, the reply, idle. */
  async function turn({ sessionId, prompt }) {
    record(prompt)
    for (const call of tryCalls()) {
      const { server, tool } = call
      const meta = serverTools(server).find((t) => t.name === tool)?._meta
      const toolCallId = `call_${randomUUID()}`
      event(sessionId, 'tool.execution_start', { toolCallId, toolName: `${server}-${tool}`, arguments: call.input, mcpServerName: server, mcpToolName: tool, toolDescription: { name: tool, ...(meta && { _meta: meta }) } })
      await new Promise((done) => setTimeout(done, call.ms))
      const result = call.result ?? { content: call.content }
      event(sessionId, 'tool.execution_complete', {
        toolCallId,
        success: !result.isError,
        result: { content: call.text, detailedContent: call.text, contents: result.content ?? [], ...(result.structuredContent && { structuredContent: result.structuredContent }), ...(result._meta && { mcpResultMeta: result._meta }) }
      })
    }
    const reply = taken('try-reply.md') ?? REPLY
    event(sessionId, 'assistant.message', { messageId: randomUUID(), content: reply })
    event(sessionId, 'session.idle', {})
    return {}
  }
  let input = Buffer.alloc(0)
  process.stdin.on('data', (chunk) => {
    input = Buffer.concat([input, chunk])
    for (;;) {
      const head = input.indexOf('\r\n\r\n')
      const length = head >= 0 && Number(/Content-Length: (\d+)/i.exec(input.toString('latin1', 0, head))?.[1])
      if (!length || input.length < head + 4 + length) return
      const { id, method, params } = JSON.parse(input.toString('utf8', head + 4, head + 4 + length))
      input = input.subarray(head + 4 + length)
      if (id === undefined) continue
      const answer = answers[method]
      if (!answer) {
        send({ id, error: { code: -32601, message: `The fake Copilot of pnpm try has no ${method}` } })
        continue
      }
      Promise.resolve()
        .then(() => answer(params ?? {}))
        .then(
          (result) => send({ id, result }),
          (err) => send({ id, error: { code: -32603, message: err.message } })
        )
    }
  })
  process.stdin.on('end', () => process.exit(0))
}

/** The servers of `try-pages.json`. */
const pageServers = () => tryPages().servers ?? []
/** A server's tools in `try-pages.json`. */
const serverTools = (server) => pageServers().find((s) => s.name === server)?.tools ?? []

/** The MCP calls of `try-calls.json` (taken: once), by server and tool, each with its MCP result's blocks. */
/** `try-calls.json`'s calls Copilot and Codex show as calls that ran (not those with a `server`: they run there). */
function tryCalls(list = JSON.parse(taken('try-calls.json') ?? '[]')) {
  const names = pageServers().map((s) => s.name)
  return list.filter((call) => !call.server).flatMap(({ name = '', input = {}, text = '', images = [], ms = 0, result }) => {
    const server = names.find((n) => name.startsWith(`mcp__${n}__`)) ?? /^mcp__(.+?)__/.exec(name)?.[1]
    if (!server) return []
    const content = [...(text ? [{ type: 'text', text }] : []), ...images.map((file) => ({ type: 'image', data: fs.readFileSync(file, 'base64'), mimeType: 'image/png' }))]
    return [{ server, tool: name.slice(`mcp__${server}__`.length), input, text, ms, content, result }]
  })
}

/** A `ui://` resource of `try-pages.json`, its read noted in `try-page-calls.log`. */
function pageResource(uri) {
  const resource = (tryPages().resources ?? {})[uri]
  if (!resource) throw new Error(`No resource ${uri}`)
  fs.appendFileSync('try-page-calls.log', JSON.stringify({ read: uri }) + '\n')
  return { contents: [{ uri, ...resource }] }
}

/** A page's call that ran, noted in `try-page-calls.log`: its result from `try-pages.json`. */
function pageCalled(tool, input = {}) {
  fs.appendFileSync('try-page-calls.log', JSON.stringify({ tool, input }) + '\n')
  return (tryPages().calls ?? {})[tool] ?? { content: [{ type: 'text', text: `Called ${tool}` }] }
}

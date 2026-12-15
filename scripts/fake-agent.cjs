// The agent CLIs pnpm try gives the app (scripts/app-launch.cjs `fakeAgents`), so a check never talks to a real agent:
// `node fake-agent.cjs <claude|codex|copilot|deepseek> ...args`. Each answers `--version` (99.0.0, newer than any real
// install) and says it is signed in. A message gets a canned reply ($RENSHI_TRY_REPLY, else the line below): Claude Code
// and Codex speak their SDK's stream, so a chat on them shows the reply and ends its turn; Copilot and DeepSeek only
// print it and exit (their chats end with an error). A Claude Code message starting `try-tools:` followed by a JSON array of
// `{ server, tool, args }` calls those tools on the chat's MCP servers instead, and replies with what they returned. A `try-reply.md` in the
// folder it works in is its next reply, once: an answer with links (the variables it asks for) keeps the message short.
const { randomUUID } = require('crypto')
const fs = require('fs')
const readline = require('readline')

const REPLY = process.env.RENSHI_TRY_REPLY || 'A canned reply from the fake agent of pnpm try.'
const [agent, ...args] = process.argv.slice(2)
const say = (message) => process.stdout.write(JSON.stringify(message) + '\n')

if (args[0] === '--version') {
  console.log({ claude: '99.0.0 (Claude Code)', codex: 'codex-cli 99.0.0', copilot: '99.0.0', deepseek: 'dsh 99.0.0' }[agent] ?? '99.0.0')
} else if (agent === 'claude' && args[0] === 'auth') {
  say({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'try@example.invalid' })
} else if (agent === 'claude') {
  claudeStream()
} else if (agent === 'codex' && args[0] === 'exec') {
  codexExec()
} else {
  console.log(REPLY)
}

/**
 * Claude Code's `--input-format stream-json` as the Agent SDK drives it: every control request answered with success,
 * every user message with the session's init (once), the reply and a successful result.
 */
function claudeStream() {
  const session = randomUUID()
  let started = false
  // Some of Claude Code's models, as it lists them.
  const efforts = { supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'], supportsAutoMode: true }
  const MODELS = [
    { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: '', ...efforts, supportsFastMode: true },
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus', description: '', ...efforts, supportsFastMode: true },
    { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet', description: '', ...efforts },
    { value: 'haiku', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku', description: '' }
  ]
  let servers = {}
  // One message at a time, in order: a tool call takes a while.
  let queue = Promise.resolve()
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.type === 'control_request') {
      // The chat's MCP servers come with initialize (`mcpServersDelivery: 'initialize'`).
      if (message.request?.subtype === 'initialize' && message.request.mcpServers) servers = message.request.mcpServers
      // Initialize: what the SDK checks before it sends a prompt (that the servers, hooks and settings it sent were read).
      const applied = { hooks_applied: true, hook_on_failure_supported: true, plugins_applied: true, managed_settings_applied: true, mcp_servers_applied: true, code_running_mcp_tools_applied: true }
      const response = { ...applied, claude_code_version: '99.0.0', commands: [], agents: [], models: MODELS, mcpServers: [], account: {}, output_style: 'default', available_output_styles: ['default'] }
      say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response } })
    } else if (message.type === 'user') {
      queue = queue.then(() => answer(message))
    }
  })

  // The mode the SDK started it in (`--permission-mode`), as the real CLI reports it.
  const modeAt = args.indexOf('--permission-mode')
  const permissionMode = (modeAt >= 0 && args[modeAt + 1]) || 'default'

  async function answer(message) {
    if (!started) {
      started = true
      say({ type: 'system', subtype: 'init', session_id: session, uuid: randomUUID(), cwd: process.cwd(), model: 'fake', permissionMode, tools: [], mcp_servers: [], slash_commands: [], terminal_slash_commands: [], apiKeySource: 'none' })
    }
    const content = message.message?.content
    const text = typeof content === 'string' ? content : (content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    // The prompt may come after the briefing's notes: the command is its last `try-tools:` line onwards.
    const at = text.lastIndexOf('try-tools:')
    const reply = at < 0 ? cannedReply() : await callTools(servers, text.slice(at + 'try-tools:'.length))
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    say({ type: 'assistant', session_id: session, uuid: randomUUID(), parent_tool_use_id: null, message: { id: randomUUID(), type: 'message', role: 'assistant', model: 'fake', content: [{ type: 'text', text: reply }], stop_reason: 'end_turn', usage } })
    say({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: session, uuid: randomUUID(), duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage, modelUsage: {}, permission_denials: [] })
  }
}

/** The folder's `try-reply.md`, taken (the next message gets the canned line again), else the canned line. */
function cannedReply() {
  try {
    const reply = fs.readFileSync('try-reply.md', 'utf8')
    fs.rmSync('try-reply.md')
    return reply
  } catch {
    return REPLY
  }
}

/** Calls each `{ server, tool, args }` of the JSON array in order, through the MCP SDK's client; their text under a heading each. */
async function callTools(servers, json) {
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
      const result = await clients[server].callTool({ name: tool, arguments: args ?? {} }, undefined, { timeout: 60_000 })
      const text = (result.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
      parts.push(`## ${tool}${result.isError ? ' (error)' : ''}\n${text}`)
    } catch (e) {
      parts.push(`## ${tool} (error)\n${e.message || e}`)
    }
  }
  for (const client of Object.values(clients)) await client.close().catch(() => {})
  return parts.join('\n\n')
}

/** `codex exec --experimental-json` as the Codex SDK drives it: the prompt on stdin, the turn's events on stdout. */
function codexExec() {
  process.stdin.resume()
  process.stdin.on('data', () => {})
  process.stdin.on('end', () => {
    say({ type: 'thread.started', thread_id: randomUUID() })
    say({ type: 'turn.started' })
    say({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: REPLY } })
    say({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } })
  })
}

// The agent CLIs pnpm try gives the app (scripts/app-launch.cjs `fakeAgents`), so a check never talks to a real agent:
// `node fake-agent.cjs <claude|codex|copilot|deepseek> ...args`. Each answers `--version` (99.0.0, newer than any real
// install) and says it is signed in. A message gets a canned reply ($RENSHI_TRY_REPLY, else the line below): Claude Code
// and Codex speak their SDK's stream, so a chat on them shows the reply and ends its turn; Copilot and DeepSeek only
// print it and exit (their chats end with an error).
const { randomUUID } = require('crypto')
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
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.type === 'control_request') {
      // Initialize: what the SDK checks before it sends a prompt (that the servers, hooks and settings it sent were read).
      const applied = { hooks_applied: true, hook_on_failure_supported: true, plugins_applied: true, managed_settings_applied: true, mcp_servers_applied: true, code_running_mcp_tools_applied: true }
      const response = { ...applied, claude_code_version: '99.0.0', commands: [], agents: [], models: [], mcpServers: [], account: {}, output_style: 'default', available_output_styles: ['default'] }
      say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response } })
    } else if (message.type === 'user') {
      if (!started) {
        started = true
        say({ type: 'system', subtype: 'init', session_id: session, uuid: randomUUID(), cwd: process.cwd(), model: 'fake', permissionMode: 'default', tools: [], mcp_servers: [], slash_commands: [], terminal_slash_commands: [], apiKeySource: 'none' })
      }
      const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
      say({ type: 'assistant', session_id: session, uuid: randomUUID(), parent_tool_use_id: null, message: { id: randomUUID(), type: 'message', role: 'assistant', model: 'fake', content: [{ type: 'text', text: REPLY }], stop_reason: 'end_turn', usage } })
      say({ type: 'result', subtype: 'success', is_error: false, result: REPLY, session_id: session, uuid: randomUUID(), duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage, modelUsage: {}, permission_denials: [] })
    }
  })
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

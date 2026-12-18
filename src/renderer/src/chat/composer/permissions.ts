import type { PermissionRequest } from '../../../../shared/core/transcript'
import { isRoutineAsk } from '../../../../features/routines/shared'
import { isExtensionAsk } from '../../../../features/browsers/shared'
import { toolLabel } from '@/chat/transcript/tool-labels'

/** A permission request as the prompt and the browser-mode bar show it. */
export interface PermissionDetail {
  /** The tool, as the transcript names it. */
  tool: string
  /** What the agent wants to do, in plain words ("run a shell command"). */
  summary: string
  /** The arguments, pretty-printed (a shell command as is). */
  args: string
  /** The arguments on one line. */
  argsLine: string
}

/** Plain-language summaries by tool (the last segment of an MCP tool name). */
const SUMMARIES: Record<string, string> = {
  call_app_api: 'call an app’s service',
  check_app: 'let an app’s code reach outside its folders',
  switch_browser: 'use one of your browsers',
  Bash: 'run a shell command',
  Edit: 'edit a file',
  MultiEdit: 'edit files',
  Write: 'write a file',
  NotebookEdit: 'edit a notebook',
  WebFetch: 'fetch a web page',
  WebSearch: 'search the web',
  Task: 'start a sub-agent',
  shell: 'run a shell command',
  apply_patch: 'change files',
  // Copilot's prompts (features/agents/main/copilot.ts names them like Claude's where it can).
  Read: 'read a file outside the project',
  Memory: 'remember a fact for later sessions'
}

/** Renshi's tools that run the project's code: asked once after an agent changed files in the folder (main's `Chat.approveProjectCode`). */
const PROJECT_CODE_TOOLS: ReadonlySet<string> = new Set(['mcp__qa__run_tests', 'mcp__qa__list_test_cases', 'mcp__settings__run_setup_script'])

const projectCodeDetail = (tool: string, change: string, detail = ''): PermissionDetail => ({
  tool,
  summary: 'run the project’s code after its changes',
  args: `Run the project’s code (tests or setup) after an agent’s changes\n${change}${detail}`,
  argsLine: `${change} (the project’s code, after an agent’s changes)`
})

export function permissionDetail(request: PermissionRequest): PermissionDetail {
  // A routine to create, change or delete: its card's rows, "When: Weekdays at 09:00".
  if (isRoutineAsk(request.input)) {
    const { title, confirm, rows } = request.input
    const lines = rows.map(({ label, value, before }) => `${label}: ${before === undefined ? '' : `${before} → `}${value}`)
    return {
      tool: toolLabel(request.toolName),
      summary: `${confirm.toLowerCase()} a routine`,
      args: [title, ...lines].join('\n'),
      argsLine: [title, ...lines].join(' ').replace(/\s+/g, ' ')
    }
  }
  // An agent's ask about a browser extension: the question, what it can do or the warning, the identity.
  if (isExtensionAsk(request.input)) {
    const { kind, extension, identity, can, warning } = request.input
    const question = request.questions?.[0]?.question ?? `${kind === 'add' ? 'Add' : 'Let agents use'} ${extension.name} on ${identity.name}?`
    const lines = [question, ...(warning ? [warning.title] : []), ...can]
    return {
      tool: toolLabel(request.toolName),
      summary: kind === 'add' ? `add ${extension.name} to ${identity.name}` : `let agents use ${extension.name} on ${identity.name}`,
      args: lines.join('\n'),
      argsLine: lines.join(' ').replace(/\s+/g, ' ')
    }
  }
  const input = request.input && typeof request.input === 'object' ? (request.input as Record<string, unknown>) : null
  const command = typeof input?.command === 'string' ? input.command : Array.isArray(input?.command) ? input.command.join(' ') : null
  const base = request.toolName.replace(/^mcp__.+__/, '')
  // A command run for the session, as main says it: on the session's environment it is asked after an agent's changes, on another always.
  if (request.job) {
    const { title, environment } = request.job
    const tool = toolLabel(request.toolName)
    if (environment) return { tool, summary: `run the project’s code on ${environment}`, args: `${title} on ${environment}`, argsLine: `${title} on ${environment}` }
    return projectCodeDetail(tool, title)
  }
  if (PROJECT_CODE_TOOLS.has(request.toolName) && typeof input?.change === 'string') {
    return projectCodeDetail(toolLabel(request.toolName), input.change, typeof input.detail === 'string' ? `\n\n${input.detail}` : '')
  }
  // The browser tools ask in one plain line ("Open a browser as Admin", "Let chat 2 use Customer").
  if (request.toolName.startsWith('mcp__qa__') && typeof input?.change === 'string') {
    const detail = typeof input.detail === 'string' ? input.detail : ''
    return {
      tool: toolLabel(request.toolName),
      summary: SUMMARIES[base] ?? `use ${toolLabel(request.toolName)}`,
      args: detail ? `${input.change}\n${detail}` : input.change,
      argsLine: input.change
    }
  }
  // The settings tools say what they change in plain words, with the full value when that shortens it (a script, a skill).
  if (request.toolName.startsWith('mcp__settings__') && typeof input?.change === 'string') {
    const detail = typeof input.detail === 'string' ? input.detail : ''
    return {
      tool: toolLabel(request.toolName),
      summary: input.scope === 'app' ? 'change Renshi’s settings (every project)' : 'change this project’s settings in Renshi',
      args: detail ? `${input.change}\n\n${detail}` : input.change,
      argsLine: input.change
    }
  }
  return {
    tool: toolLabel(request.toolName),
    summary: SUMMARIES[base] ?? `use ${toolLabel(request.toolName)}`,
    args: command ?? (input ? JSON.stringify(input, null, 2) : ''),
    argsLine: command?.replace(/\s+/g, ' ').trim() ?? (input ? JSON.stringify(input) : '')
  }
}

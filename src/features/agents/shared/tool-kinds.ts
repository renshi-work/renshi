/**
 * The tool vocabulary shared by the runners (which name a call's transcript row) and the renderer (which draws it):
 * row names are stored in saved transcripts, so a name here never changes, it only gains entries.
 */

/** What a tool call does, for its row's icon and the turn's counts. */
export type ToolKind = 'shell' | 'read' | 'edit' | 'search' | 'browser' | 'web' | 'other'

/** Copilot's built-in tools under the Claude-style names the transcript and the permission prompt already describe. */
export const COPILOT_TOOL_NAMES: Record<string, string> = {
  bash: 'Shell',
  powershell: 'Shell',
  shell: 'Shell',
  view: 'Read',
  read: 'Read',
  create: 'Write',
  edit: 'Edit',
  str_replace: 'Edit',
  str_replace_editor: 'Edit',
  apply_patch: 'Edit',
  web_fetch: 'WebFetch',
  fetch: 'WebFetch',
  web_search: 'Web search',
  grep: 'Grep',
  glob: 'Glob'
}

/** The rows Codex's thread items become (`codex exec` names none of them). */
export const CODEX_TOOL_NAMES = {
  command_execution: 'Shell',
  file_change: 'Edit files',
  web_search: 'Web search'
} as const

/** Tool names as the runners report them (Claude Code's own, Codex's and Copilot's mapped ones). */
const TOOL_KINDS: Record<string, ToolKind> = {
  Bash: 'shell',
  Shell: 'shell',
  PowerShell: 'shell',
  BashOutput: 'shell',
  Read: 'read',
  NotebookRead: 'read',
  Edit: 'edit',
  Write: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  'Edit files': 'edit',
  Grep: 'search',
  Glob: 'search',
  'Web search': 'search',
  WebSearch: 'search',
  WebFetch: 'web'
}

/** A row's kind from its name; the app's Playwright tools (`browser_*`, shown bare) are the browser. */
export function toolKind(name: string): ToolKind {
  if (name.startsWith('browser_')) return 'browser'
  return TOOL_KINDS[name] ?? 'other'
}

/**
 * Where the images a call returned show: in the `thread`, above the answer (what the user asked an MCP server for), only
 * in the call's opened `row` (the agent's own work: Renshi's tools, a subagent's calls), or nowhere, so they are not
 * kept (a file it read, which the row names).
 */
export function toolImagePlace(call: { name: string; parent?: string }): 'thread' | 'row' | 'none' {
  if (toolKind(call.name) === 'read') return 'none'
  return call.name.startsWith('mcp__') && !call.parent ? 'thread' : 'row'
}

/** The tools that start a subagent (Claude Code's Agent, formerly Task; Copilot's task). */
export const SUBAGENT_TOOLS: ReadonlySet<string> = new Set(['Agent', 'Task', 'task'])

/** The tools that ask the user questions (Claude Code's AskUserQuestion, Renshi's ask_user for Codex): their rows show the answers. */
export const ASK_TOOLS: ReadonlySet<string> = new Set(['AskUserQuestion', 'ask_user'])

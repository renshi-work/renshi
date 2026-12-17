import type { SessionEvent } from '@microsoft/copilot-sdk'
import { APP_TOOL, isAppServer } from '../../../shared/core/app-servers'
import { COPILOT_TOOL_NAMES } from '../shared/tool-kinds'
import { resultContent, truncate, type ToolResult } from './runner'

/**
 * How the three agents' tool calls are named on their transcript rows. One rule for MCP tools: the app's own servers'
 * tools by bare name (`record_check`, `browser_click`), any other server's as `mcp__<server>__<tool>`, the way Claude
 * Code reports them. Saved transcripts hold these names: they must never change.
 */

/** A row's name from a server and a tool given apart (Codex, Copilot). */
export const mcpRowName = (server: string, tool: string): string => (isAppServer(server) ? tool : `mcp__${server}__${tool}`)

/** A row's name from Claude Code's full tool name (`mcp__qa__record_check` → `record_check`; others as they are). */
export const appToolRowName = (fullName: string): string => fullName.replace(APP_TOOL, '')

type Args = Record<string, unknown>
const asArgs = (value: unknown): Args => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Args) : {})

/** A Copilot call's transcript name and input (built-in tools in Claude's words, a path as `file_path`). */
export function copilotToolRow(data: Extract<SessionEvent, { type: 'tool.execution_start' }>['data']): { name: string; input: unknown } {
  if (data.mcpServerName && data.mcpToolName) return { name: mcpRowName(data.mcpServerName, data.mcpToolName), input: data.arguments }
  const args = asArgs(data.arguments)
  if (data.shellToolInfo) {
    return { name: 'Shell', input: { ...args, command: data.shellToolInfo.displayCommand ?? args.command } }
  }
  const name = COPILOT_TOOL_NAMES[data.toolName] ?? data.toolName
  const path = args.path ?? args.file_path ?? args.filePath
  return { name, input: path !== undefined && args.file_path === undefined ? { ...args, file_path: path } : data.arguments }
}

/** A Copilot call's end, the main agent's or a subagent's (`parent`, for a call the chat never saw start). */
export function copilotToolResult(data: Extract<SessionEvent, { type: 'tool.execution_complete' }>['data'], parent?: string): ToolResult {
  const { success, result, error } = data
  // What the tool returned, else what the model was given: the second repeats the first's images.
  const images = resultContent(result?.contents).images ?? resultContent(result?.binaryResultsForLlm).images
  return {
    status: success ? 'done' : 'error',
    output: truncate(success ? (result?.detailedContent ?? result?.content ?? '') : (error?.message ?? result?.content ?? '')),
    ...(images && { images }),
    ...(parent ? { parent } : {})
  }
}

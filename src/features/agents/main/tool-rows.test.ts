import { describe, expect, it } from 'vitest'
import { appToolRowName, copilotToolResult, copilotToolRow, mcpRowName } from './tool-rows'

type Start = Parameters<typeof copilotToolRow>[0]
type End = Parameters<typeof copilotToolResult>[0]
const start = (data: Partial<Start>) => ({ toolCallId: 'c1', toolName: 'x', arguments: {}, ...data }) as Start

// The names below are the ones saved transcripts hold: they must stay byte-identical.
describe('row names', () => {
  const cases: [server: string, tool: string, row: string][] = [
    ['qa', 'record_check', 'record_check'],
    ['playwright', 'browser_click', 'browser_click'],
    ['settings', 'change_setting', 'change_setting'],
    ['linear_globex', 'save_issue', 'mcp__linear_globex__save_issue'],
    ['github', 'create_pull_request', 'mcp__github__create_pull_request']
  ]

  it.each(cases)('names %s’s %s the same from the three spellings', (server, tool, row) => {
    expect(appToolRowName(`mcp__${server}__${tool}`)).toBe(row) // Claude Code
    expect(mcpRowName(server, tool)).toBe(row) // Codex
    expect(copilotToolRow(start({ mcpServerName: server, mcpToolName: tool })).name).toBe(row) // Copilot
  })

  it('keeps Claude Code’s own tools as they are', () => {
    expect(appToolRowName('Bash')).toBe('Bash')
    expect(appToolRowName('mcp__qaa__x')).toBe('mcp__qaa__x')
  })
})

describe('copilotToolRow', () => {
  it('names built-in tools in Claude’s words, a path as file_path', () => {
    expect(copilotToolRow(start({ toolName: 'view', arguments: { path: '/a.ts' } }))).toEqual({ name: 'Read', input: { path: '/a.ts', file_path: '/a.ts' } })
    expect(copilotToolRow(start({ toolName: 'create', arguments: { file_path: '/b.ts' } }))).toEqual({ name: 'Write', input: { file_path: '/b.ts' } })
    expect(copilotToolRow(start({ toolName: 'web_search', arguments: { query: 'q' } }))).toEqual({ name: 'Web search', input: { query: 'q' } })
    expect(copilotToolRow(start({ toolName: 'report_intent', arguments: { intent: 'i' } }))).toEqual({ name: 'report_intent', input: { intent: 'i' } })
  })

  it('shows a shell call’s display command', () => {
    const row = copilotToolRow(start({ toolName: 'bash', arguments: { command: 'ls -la', description: 'List' }, shellToolInfo: { displayCommand: 'ls' } as Start['shellToolInfo'] }))
    expect(row).toEqual({ name: 'Shell', input: { command: 'ls', description: 'List' } })
  })
})

describe('copilotToolResult', () => {
  it('gives its status and output, and a parent only for a subagent’s call', () => {
    const done = copilotToolResult({ toolCallId: 'c1', success: true, result: { content: 'short', detailedContent: 'long' } } as End)
    expect(done).toEqual({ status: 'done', output: 'long' })
    const failed = copilotToolResult({ toolCallId: 'c2', success: false, error: { message: 'boom' } } as End, 'p1')
    expect(failed).toEqual({ status: 'error', output: 'boom', parent: 'p1' })
  })
})

import { describe, expect, it } from 'vitest'
import { CODEX_TOOL_NAMES, COPILOT_TOOL_NAMES, toolImagePlace, toolKind } from './tool-kinds'

describe('toolKind', () => {
  it('gives every name a runner maps a call to a kind', () => {
    for (const name of [...Object.values(COPILOT_TOOL_NAMES), ...Object.values(CODEX_TOOL_NAMES)]) expect(toolKind(name), name).not.toBe('other')
  })

  it('reads Claude Code’s own names, the mapped ones and the app’s browser tools', () => {
    expect(toolKind('Bash')).toBe('shell')
    expect(toolKind('Shell')).toBe('shell')
    expect(toolKind('Read')).toBe('read')
    expect(toolKind('Edit files')).toBe('edit')
    expect(toolKind('Web search')).toBe('search')
    expect(toolKind('WebFetch')).toBe('web')
    expect(toolKind('browser_click')).toBe('browser')
    expect(toolKind('record_check')).toBe('other')
    expect(toolKind('mcp__linear__save_issue')).toBe('other')
  })
})

describe('toolImagePlace', () => {
  it('puts what an MCP server returned to the main agent in the thread', () => {
    expect(toolImagePlace({ name: 'mcp__granola__render_ui' })).toBe('thread')
  })

  it('keeps a subagent’s and Renshi’s own in the call’s row', () => {
    expect(toolImagePlace({ name: 'mcp__granola__render_ui', parent: 'task1' })).toBe('row')
    expect(toolImagePlace({ name: 'browser_take_screenshot' })).toBe('row')
    expect(toolImagePlace({ name: 'check_app' })).toBe('row')
    expect(toolImagePlace({ name: '' })).toBe('row')
  })

  it('shows none of a file the agent read, whichever agent it is', () => {
    for (const name of ['Read', COPILOT_TOOL_NAMES.view]) expect(toolImagePlace({ name }), name).toBe('none')
  })
})

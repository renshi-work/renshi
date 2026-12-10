import { describe, expect, it } from 'vitest'
import { CODEX_TOOL_NAMES, COPILOT_TOOL_NAMES, toolKind } from './tool-kinds'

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

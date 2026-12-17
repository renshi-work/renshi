import { describe, expect, it } from 'vitest'
import { connectorSummary, defaultAccess, toolAccess, toolGroup, type ConnectorTool } from './apps'

const tool = (name: string, readOnly: boolean): ConnectorTool => ({ name, title: name, description: '', readOnly })

describe("a connector's tools", () => {
  it('lets the agent read freely and asks before anything else, unless the user chose', () => {
    expect(defaultAccess(tool('list_issues', true))).toBe('allow')
    expect(defaultAccess(tool('save_issue', false))).toBe('ask')
    expect(toolAccess({ access: { save_issue: 'off' } }, tool('save_issue', false))).toBe('off')
    expect(toolAccess({ access: {} }, tool('save_issue', false))).toBe('ask')
  })

  it('sums up what the agent may do in a few words', () => {
    const tools = [tool('list_issues', true), tool('get_issue', true), tool('save_issue', false), tool('delete_comment', false)]
    expect(connectorSummary({ tools })).toBe('Reads freely · asks before 2 changes')
    expect(connectorSummary({ tools, access: { save_issue: 'allow', delete_comment: 'off', get_issue: 'off' } })).toBe('1 of 2 reads allowed · 1 change allowed · 2 off')
  })

  it("puts an app's own tools that run the project's code in a group of their own, asked as commands", () => {
    const own = (name: string, asks: ConnectorTool['asks'], readOnly = false): ConnectorTool => ({ ...tool(name, readOnly), asks })
    const tools = [own('list_test_batches', 'never', true), own('stop_test_batch', 'never'), own('run_tests', 'command'), own('list_test_cases', 'command'), own('forget', 'each')]
    expect(tools.map(toolGroup)).toEqual(['read', 'write', 'command', 'command', 'write'])
    expect(tools.map(defaultAccess)).toEqual(['allow', 'allow', 'ask', 'ask', 'ask'])
    expect(connectorSummary({ tools })).toBe('Reads freely · 1 change allowed · asks before 1 change · asks before running the project’s code')
    expect(connectorSummary({ tools, access: { forget: 'allow' } })).toBe('Reads freely · changes freely · asks before running the project’s code')
    expect(connectorSummary({ tools, access: { forget: 'allow', run_tests: 'allow', list_test_cases: 'allow' } })).toBe('Reads and changes freely · runs the project’s code freely')
    expect(connectorSummary({ tools, access: { forget: 'allow', run_tests: 'off', list_test_cases: 'off' } })).toBe('Reads freely · changes freely · 2 off')
  })
})

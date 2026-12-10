import { describe, expect, it } from 'vitest'
import { connectorSummary, defaultAccess, toolAccess, type ConnectorTool } from './apps'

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
})

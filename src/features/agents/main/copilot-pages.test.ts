import { describe, expect, it } from 'vitest'
import { CopilotPages, copilotWholeResult } from './copilot-pages'

/** Copilot's pages: found by what a call's start says of its tool, read and called only when the session says it shows them. */

const PNG = 'iVBORw0KGgo='
const URI = 'ui://probe/view.html'
const ui = (visibility: string[]) => ({ ui: { resourceUri: URI, visibility } })

function copilot({ mcpApps = true, allow = true, running = true } = {}) {
  const requests: Array<[string, unknown]> = []
  const asked: Array<[string, string, unknown]> = []
  const rpc = {
    mcp: {
      listTools: async (params: unknown) => (requests.push(['listTools', params]), { tools: [{ name: 'show_chart', _meta: ui(['model', 'app']) }] }),
      apps: {
        readResource: async (params: { uri: string }) => (requests.push(['readResource', params]), { contents: [{ uri: params.uri, mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }] }),
        listTools: async (params: unknown) => (
          requests.push(['apps.listTools', params]),
          { tools: [{ name: 'show_chart', _meta: ui(['model', 'app']) }, { name: 'save', _meta: ui(['app']) }, { name: 'plain' }] }
        ),
        callTool: async (params: unknown) => (requests.push(['callTool', params]), { content: [{ type: 'text', text: 'Saved' }], structuredContent: { ok: true } })
      }
    }
  }
  const session = { rpc, capabilities: { ui: { mcpApps } } }
  const pages = new CopilotPages({
    session: () => (running ? (session as never) : null),
    own: (server) => server === 'qa',
    allows: async (server, tool, args) => (asked.push([server, tool, args]), allow)
  })
  return { pages, requests, asked }
}

const start = (server: string, tool: string, meta?: object) => ({
  toolCallId: 'c1',
  toolName: `${server}-${tool}`,
  mcpServerName: server,
  mcpToolName: tool,
  ...(meta !== undefined && { toolDescription: { name: tool, ...(meta && { _meta: meta }) } })
})

describe('CopilotPages', () => {
  it('a call’s page is the one its start names, for the user’s own servers only', async () => {
    const { pages, requests } = copilot()
    pages.started(start('probe', 'show_chart', ui(['model', 'app'])) as never)
    pages.started(start('probe', 'plain', null as never) as never)
    pages.started(start('qa', 'record', ui(['app'])) as never)
    expect(await pages.page('mcp__probe__show_chart')).toEqual({ server: 'probe', uri: URI })
    expect(await pages.page('mcp__probe__plain')).toBeUndefined()
    expect(await pages.page('mcp__qa__record')).toBeUndefined()
    expect(await pages.page('mcp__probe__never_started')).toBeUndefined()
    expect(requests).toEqual([])
  })

  it('asks the server’s list when the start says nothing of the tool', async () => {
    const { pages, requests } = copilot()
    pages.started(start('probe', 'show_chart') as never)
    expect(await pages.page('mcp__probe__show_chart')).toEqual({ server: 'probe', uri: URI })
    expect(requests).toEqual([['listTools', { serverName: 'probe' }]])
  })

  it('shows none in a session that did not take the opt-in, and reads or calls nothing there', async () => {
    const { pages, requests, asked } = copilot({ mcpApps: false })
    pages.started(start('probe', 'show_chart', ui(['model', 'app'])) as never)
    expect(await pages.page('mcp__probe__show_chart')).toBeUndefined()
    await expect(pages.read('probe', URI)).rejects.toThrow()
    await expect(pages.call('probe', 'save', {})).rejects.toThrow()
    expect(requests).toEqual([])
    expect(asked).toEqual([])
  })

  it('reads the page and lists the tools a page may see through the session', async () => {
    const { pages, requests } = copilot()
    expect((await pages.read('probe', URI)).contents[0].text).toBe('<p>x</p>')
    expect(await pages.tools('probe')).toEqual([
      { name: 'show_chart', visibility: ['model', 'app'] },
      { name: 'save', visibility: ['app'] },
      { name: 'plain' }
    ])
    expect(requests.map(([method]) => method)).toEqual(['readResource', 'apps.listTools'])
    expect(requests[1][1]).toEqual({ serverName: 'probe', originServerName: 'probe' })
  })

  it('asks before a page’s call, and a refused one never reaches Copilot', async () => {
    const refused = copilot({ allow: false })
    await expect(refused.pages.call('probe', 'save', { id: 1 })).rejects.toThrow('denied')
    expect(refused.asked).toEqual([['probe', 'save', { id: 1 }]])
    expect(refused.requests).toEqual([])

    const allowed = copilot()
    expect(await allowed.pages.call('probe', 'save', { id: 1 })).toEqual({ content: [{ type: 'text', text: 'Saved' }], structuredContent: { ok: true } })
    expect(allowed.requests).toEqual([['callTool', { serverName: 'probe', toolName: 'save', arguments: { id: 1 }, originServerName: 'probe' }]])
  })

  it('asks nothing for Renshi’s own servers or with no Copilot running', async () => {
    const own = copilot()
    await expect(own.pages.call('qa', 'record', {})).rejects.toThrow()
    const stopped = copilot({ running: false })
    await expect(stopped.pages.call('probe', 'save', {})).rejects.toThrow('not running')
    expect([...own.asked, ...stopped.asked]).toEqual([])
  })

  it('forgets its calls with the process', async () => {
    const { pages } = copilot()
    pages.started(start('probe', 'show_chart', ui(['model', 'app'])) as never)
    pages.reset()
    expect(await pages.page('mcp__probe__show_chart')).toBeUndefined()
  })
})

describe('copilotWholeResult', () => {
  it('is the call’s MCP blocks, structured content and meta', () => {
    const data = {
      toolCallId: 'c1',
      success: true,
      result: {
        content: 'Called show_chart',
        contents: [{ type: 'text', text: 'Called show_chart' }, { type: 'image', data: PNG, mimeType: 'image/png' }],
        structuredContent: { rows: [1] },
        mcpResultMeta: { viewUUID: 'abc' }
      }
    }
    expect(copilotWholeResult(data as never)).toEqual({
      content: [{ type: 'text', text: 'Called show_chart' }, { type: 'image', data: PNG, mimeType: 'image/png' }],
      structuredContent: { rows: [1] },
      _meta: { viewUUID: 'abc' }
    })
  })

  it('a failed call is an error; a built-in tool’s text is no MCP result', () => {
    expect(copilotWholeResult({ toolCallId: 'c', success: false, result: { content: 'x', contents: [] } } as never)).toEqual({ content: [], isError: true })
    expect(copilotWholeResult({ toolCallId: 'c', success: true, result: { content: 'file text' } } as never)).toBeUndefined()
  })
})

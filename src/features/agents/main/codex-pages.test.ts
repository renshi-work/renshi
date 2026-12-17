import { describe, expect, it } from 'vitest'
import type { CodexAppServer, CodexAppServerLaunch } from './codex-workspaces/app-server'
import { CODEX_PAGES, CodexPages, codexConfigArgs, codexWholeResult } from './codex-pages'

/** Codex's pages: a side app-server, started for a call of a user's server, lists, reads and calls; a page's call is asked first. */

const PNG = 'iVBORw0KGgo='
const URI = 'ui://probe/view.html'
const ui = (visibility: string[]) => ({ ui: { resourceUri: URI, visibility } })
const LAUNCH: CodexAppServerLaunch = { executable: '/bin/codex', env: { CODEX_HOME: '/home/.codex' }, cwd: '/work/shop', args: ['-c', 'mcp_servers.qa.url="http://mcp/qa"'] }

function codex({ allow = true, running = true, failOpen = false } = {}) {
  const requests: Array<[string, unknown]> = []
  const asked: Array<[string, string, unknown]> = []
  const opened: Array<{ launch: CodexAppServerLaunch; signal: AbortSignal }> = []
  const answer = (method: string, params: Record<string, unknown>): unknown => {
    switch (method) {
      case 'mcpServerStatus/list':
        return { data: [{ name: params.serverName, tools: { show_chart: { name: 'show_chart', _meta: ui(['model', 'app']) }, save: { name: 'save', _meta: ui(['app']) }, plain: { name: 'plain' } } }] }
      case 'mcpServer/resource/read':
        return { contents: [{ uri: params.uri, mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }], originCallId: null }
      case 'thread/start':
        return { thread: { id: 'th1' } }
      case 'mcpServer/tool/call':
        return { content: [{ type: 'text', text: 'Saved' }], structuredContent: { ok: true } }
    }
    throw new Error(`unknown ${method}`)
  }
  const server: CodexAppServer = {
    request: async <T,>(method: string, params: unknown) => (requests.push([method, params]), answer(method, params as Record<string, unknown>) as T),
    notification: async () => undefined as never,
    close: () => {}
  }
  const pages = new CodexPages({
    launch: () => (running ? LAUNCH : null),
    own: (server) => server === 'qa',
    allows: async (server, tool, args) => (asked.push([server, tool, args]), allow),
    open: async (launch, signal) => {
      opened.push({ launch, signal })
      if (failOpen) throw new Error('no app-server')
      return server
    }
  })
  return { pages, requests, asked, opened }
}

describe('CodexPages', () => {
  it('starts no app-server for a call of Renshi’s own servers, or one it never saw start', async () => {
    const { pages, opened } = codex()
    pages.started('qa', 'record')
    expect(await pages.page('mcp__qa__record')).toBeUndefined()
    expect(await pages.page('mcp__probe__show_chart')).toBeUndefined()
    expect(opened).toEqual([])
  })

  it('finds a call’s page in its server’s list, read once, from an app-server started as the turns run Codex', async () => {
    const { pages, requests, opened } = codex()
    pages.started('probe', 'show_chart')
    pages.started('probe', 'plain')
    expect(await pages.page('mcp__probe__show_chart')).toEqual({ server: 'probe', uri: URI })
    expect(await pages.page('mcp__probe__plain')).toBeUndefined()
    expect(requests).toEqual([['mcpServerStatus/list', { detail: 'toolsAndAuthOnly', serverName: 'probe' }]])
    expect(opened).toHaveLength(1)
    expect(opened[0].launch).toEqual({ ...LAUNCH, capabilities: CODEX_PAGES.capabilities })
  })

  it('shows none when the app-server cannot start, and tries again at the next call', async () => {
    const { pages, opened } = codex({ failOpen: true })
    pages.started('probe', 'show_chart')
    expect(await pages.page('mcp__probe__show_chart')).toBeUndefined()
    expect(await pages.page('mcp__probe__show_chart')).toBeUndefined()
    expect(opened).toHaveLength(2)
  })

  it('reads the page with no thread, and lists the server’s tools as a page sees them', async () => {
    const { pages, requests } = codex()
    expect(await pages.read('probe', URI)).toEqual({ contents: [{ uri: URI, mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }] })
    expect(await pages.tools('probe')).toEqual([{ name: 'show_chart', visibility: ['model', 'app'] }, { name: 'save', visibility: ['app'] }, { name: 'plain' }])
    expect(requests.map(([method]) => method)).toEqual(['mcpServer/resource/read', 'mcpServerStatus/list'])
  })

  it('asks before a page’s call; a refused one never reaches Codex, an allowed one runs in an ephemeral thread', async () => {
    const refused = codex({ allow: false })
    await expect(refused.pages.call('probe', 'save', { id: 1 })).rejects.toThrow('denied')
    expect(refused.asked).toEqual([['probe', 'save', { id: 1 }]])
    expect(refused.requests).toEqual([])
    expect(refused.opened).toEqual([])

    const allowed = codex()
    expect(await allowed.pages.call('probe', 'save', { id: 1 })).toEqual({ content: [{ type: 'text', text: 'Saved' }], structuredContent: { ok: true } })
    await allowed.pages.call('probe', 'save', { id: 2 })
    expect(allowed.requests).toEqual([
      ['thread/start', { ephemeral: true, cwd: '/work/shop', approvalPolicy: 'never' }],
      ['mcpServer/tool/call', { threadId: 'th1', server: 'probe', tool: 'save', arguments: { id: 1 } }],
      ['mcpServer/tool/call', { threadId: 'th1', server: 'probe', tool: 'save', arguments: { id: 2 } }]
    ])
  })

  it('asks nothing for Renshi’s own servers or with no Codex running', async () => {
    const own = codex()
    await expect(own.pages.call('qa', 'record', {})).rejects.toThrow()
    const stopped = codex({ running: false })
    await expect(stopped.pages.call('probe', 'save', {})).rejects.toThrow('not running')
    expect([...own.asked, ...stopped.asked]).toEqual([])
  })

  it('ends its app-server when Codex runs otherwise, and starts another for the next page', async () => {
    const { pages, opened } = codex()
    pages.started('probe', 'show_chart')
    await pages.page('mcp__probe__show_chart')
    pages.close()
    expect(opened[0].signal.aborted).toBe(true)
    pages.started('probe', 'show_chart')
    expect(await pages.page('mcp__probe__show_chart')).toEqual({ server: 'probe', uri: URI })
    expect(opened).toHaveLength(2)
  })
})

describe('codexConfigArgs', () => {
  it('passes the config as the Codex SDK does: tables as dotted keys, inline tables quoted where needed', () => {
    const config = {
      model_provider: 'renshi_x',
      shell_environment_policy: { ignore_default_excludes: true, exclude: ['CODEX_API_KEY', 'RENSHI_MCP_TOKEN'] },
      mcp_servers: { qa: { url: 'http://mcp/qa', tool_timeout_sec: 900 }, off: {} },
      plugins: { 'chrome@openai-bundled': { enabled: false } },
      skipped: undefined
    }
    expect(codexConfigArgs(config)).toEqual([
      '-c', 'model_provider="renshi_x"',
      '-c', 'shell_environment_policy.ignore_default_excludes=true',
      '-c', 'shell_environment_policy.exclude=["CODEX_API_KEY", "RENSHI_MCP_TOKEN"]',
      '-c', 'mcp_servers.qa.url="http://mcp/qa"',
      '-c', 'mcp_servers.qa.tool_timeout_sec=900',
      '-c', 'mcp_servers.off={}',
      '-c', 'plugins.chrome@openai-bundled.enabled=false'
    ])
  })
})

describe('codexWholeResult', () => {
  it('is the call’s MCP blocks, structured content and meta', () => {
    const item = { id: 'i', type: 'mcp_tool_call', server: 'probe', tool: 'show_chart', arguments: {}, status: 'completed', result: { content: [{ type: 'image', data: PNG, mimeType: 'image/png' }], structured_content: { rows: [1] }, _meta: { viewUUID: 'abc' } } }
    expect(codexWholeResult(item as never)).toEqual({ content: [{ type: 'image', data: PNG, mimeType: 'image/png' }], structuredContent: { rows: [1] }, _meta: { viewUUID: 'abc' } })
  })

  it('none for a failed call without a result', () => {
    expect(codexWholeResult({ id: 'i', type: 'mcp_tool_call', server: 's', tool: 't', arguments: {}, status: 'failed', error: { message: 'x' } } as never)).toBeUndefined()
  })
})

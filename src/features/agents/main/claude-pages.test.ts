import { describe, expect, it } from 'vitest'
import { CLAUDE_PAGES, ClaudePages, claudeServerKey, wholeResult } from './claude-pages'

/** Claude Code's pages: found by the tool's `_meta.ui`, read and called only when the running CLI says it can. */

const PNG = 'iVBORw0KGgo='
const statuses = [
  {
    name: 'claude.ai Mobbin',
    status: 'connected' as const,
    tools: [
      { name: 'search_screens', _meta: { ui: { resourceUri: 'ui://mobbin/search.html', visibility: ['model', 'app'] } } },
      { name: 'save_content', _meta: { ui: { resourceUri: 'ui://mobbin/search.html', visibility: ['app'] } } },
      { name: 'plain' },
      { name: 'bad', _meta: { ui: { resourceUri: 'https://mobbin.com/page' } } }
    ]
  },
  { name: 'qa', status: 'connected' as const, tools: [{ name: 'record_check', _meta: { ui: { resourceUri: 'ui://qa/x.html' } } }] }
]

function claude(capabilities: readonly string[] = [...CLAUDE_PAGES.show, ...CLAUDE_PAGES.call], answer: (request: Record<string, unknown>) => unknown = () => ({})) {
  const requests: Array<Record<string, unknown>> = []
  let asked = 0
  const q = {
    mcpServerStatus: async () => (asked++, statuses),
    readMcpResource: async (server: string, uri: string) => ({ contents: [{ uri, mimeType: 'text/html', text: `<p>${server}</p>` }] }),
    request: async (request: Record<string, unknown>) => (requests.push(request), answer(request))
  }
  const pages = new ClaudePages({ query: () => q as never, capabilities: () => new Set(capabilities), own: (server) => server === 'qa' })
  return { pages, requests, asked: () => asked }
}

describe('wholeResult', () => {
  it('puts the images back in MCP’s shape and leaves out the line naming the file Claude Code saved', () => {
    const reported = {
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } },
        { type: 'text', text: '[Image: source: /Users/me/.claude/projects/x/tool-results/mcp-blob.png]' },
        { type: 'text', text: '{"rows":[1]}' }
      ],
      structuredContent: { rows: [1] },
      _meta: { viewUUID: 'abc' }
    }
    expect(wholeResult(reported)).toEqual({
      content: [
        { type: 'image', data: PNG, mimeType: 'image/png' },
        { type: 'text', text: '{"rows":[1]}' }
      ],
      structuredContent: { rows: [1] },
      _meta: { viewUUID: 'abc' }
    })
  })

  it('keeps MCP’s own shape as it is, and takes nothing that is no MCP result', () => {
    const mcp = { content: [{ type: 'image', data: PNG, mimeType: 'image/png' }], isError: true }
    expect(wholeResult(mcp)).toEqual(mcp)
    expect(wholeResult('text')).toBeUndefined()
    expect(wholeResult({ stdout: 'x' })).toBeUndefined()
    expect(wholeResult([{ type: 'text' }])).toBeUndefined()
  })
})

describe('ClaudePages', () => {
  it('finds a tool’s page among the servers Claude Code reports, by the name its rows have', async () => {
    const { pages } = claude()
    expect(claudeServerKey('claude.ai Mobbin')).toBe('claude_ai_Mobbin')
    expect(await pages.page('mcp__claude_ai_Mobbin__search_screens')).toEqual({ server: 'claude.ai Mobbin', uri: 'ui://mobbin/search.html' })
    expect(await pages.page('mcp__claude_ai_Mobbin__plain')).toBeUndefined()
    expect(await pages.page('mcp__claude_ai_Mobbin__bad')).toBeUndefined()
    expect(await pages.page('Bash')).toBeUndefined()
  })

  it('shows no page of the app’s own servers, nor any with a Claude Code that does not say it can', async () => {
    expect(await claude().pages.page('mcp__qa__record_check')).toBeUndefined()
    const old = claude(['mcp_read_resource_v1'])
    expect(await old.pages.page('mcp__claude_ai_Mobbin__search_screens')).toBeUndefined()
    expect(old.asked()).toBe(0)
    await expect(old.pages.read('claude.ai Mobbin', 'ui://mobbin/search.html')).rejects.toThrow()
  })

  it('gives a page its server’s tools with who may call them', async () => {
    expect(await claude().pages.tools('claude.ai Mobbin')).toEqual([
      { name: 'search_screens', visibility: ['model', 'app'] },
      { name: 'save_content', visibility: ['app'] },
      { name: 'plain' },
      { name: 'bad' }
    ])
  })

  it('calls a tool for a page with the user asked and the result kept from the model, and names the page while it waits', async () => {
    let during: string | undefined
    const { pages, requests } = claude(undefined, (request) => {
      during = pages.askedBy(request.tool as string, request.arguments)
      return { subtype: 'success', response: { content: [{ type: 'text', text: 'saved' }] } }
    })
    expect(await pages.call('claude.ai Mobbin', 'save_content', { screen: 'Tempo' })).toEqual({ content: [{ type: 'text', text: 'saved' }] })
    expect(requests).toEqual([
      { subtype: 'mcp_call', tool: 'mcp__claude_ai_Mobbin__save_content', arguments: { screen: 'Tempo' }, result_not_for_model: true, check_permissions: true }
    ])
    expect(during).toBe('claude.ai Mobbin')
    // Not once it is over, nor for another input.
    expect(pages.askedBy('mcp__claude_ai_Mobbin__save_content', { screen: 'Tempo' })).toBeUndefined()
  })

  it('refuses a page’s call with a Claude Code that would run it without asking (2.1.311)', async () => {
    const { pages, requests } = claude([...CLAUDE_PAGES.show, 'mcp_call_result_not_for_model_v1'])
    await expect(pages.call('claude.ai Mobbin', 'save_content', {})).rejects.toThrow('cannot ask')
    await expect(claude().pages.call('qa', 'record_check', {})).rejects.toThrow()
    expect(requests).toEqual([])
  })

  it('says a refused call failed', async () => {
    const { pages } = claude(undefined, () => Promise.reject(new Error('The tool did not run: no')))
    await expect(pages.call('claude.ai Mobbin', 'save_content', {})).rejects.toThrow('did not run')
    expect(pages.askedBy('mcp__claude_ai_Mobbin__save_content', {})).toBeUndefined()
  })
})
